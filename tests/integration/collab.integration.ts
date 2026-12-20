import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { scenario } from "@archflow/contracts";
import {
  CLOSE,
  Y,
  canonicalJson,
  encoding,
  materialize,
  setNodeField,
  setLayout,
  addNode,
  updateFrame,
  type Obj,
} from "@archflow/collab";
import {
  call,
  connect,
  newProject,
  newUser,
  share,
  startCollab,
  ticket,
  until,
  type Project,
  type Stack,
  type User,
} from "./stack.js";

const stack: Stack = inject("stack");
let collab: Awaited<ReturnType<typeof startCollab>>;
const clients: { destroy(): void }[] = [];
const track = <T extends { destroy(): void }>(c: T) => (clients.push(c), c);

beforeAll(async () => {
  collab = await startCollab(stack, { updatesPerSecond: 60 });
});
afterAll(async () => {
  clients.forEach((c) => c.destroy());
  await collab.server.close();
});

const graph = () => JSON.parse(JSON.stringify(scenario(0))) as Obj;
const nodesOf = (c: { doc: Y.Doc }) =>
  (materialize(c.doc)?.model["nodes"] as Obj[] | undefined) ?? [];
async function team() {
  const [owner, editor, viewer, outsider] = await Promise.all(
    ["own", "edi", "vie", "out"].map((n) => newUser(stack, n)),
  );
  const project = await newProject(owner!);
  await call(stack, "POST", `${project.base}/versions`, owner!.token, {
    document: graph(),
    message: "seed",
  });
  await share(owner!, project, editor!, "editor");
  await share(owner!, project, viewer!, "viewer");
  return {
    owner: owner!,
    editor: editor!,
    viewer: viewer!,
    outsider: outsider!,
    project,
  };
}
const open = async (u: User, p: Project) => {
  const c = track(connect(u, p, collab.url));
  await c.whenSynced();
  return c;
};
const appId = () =>
  String((graph()["nodes"] as Obj[]).find((n) => n["kind"] === "app")!["id"]);

describe("two real clients over real sockets", () => {
  test("the first open seeds the live document from the project's head version", async () => {
    const t = await team();
    const a = await open(t.owner, t.project);
    expect(canonicalJson(materialize(a.doc)!.model)).toBe(
      canonicalJson(graph()),
    );
  });

  test("an edit by one client reaches the other and both materialize identically", async () => {
    const t = await team();
    const [a, b] = [
      await open(t.owner, t.project),
      await open(t.editor, t.project),
    ];
    setNodeField(a.doc, appId(), "slots", 11);
    await until(
      () => nodesOf(b).find((n) => n["id"] === appId())?.["slots"] === 11,
      3000,
      "propagation",
    );
    expect(canonicalJson(materialize(a.doc))).toBe(
      canonicalJson(materialize(b.doc)),
    );
  });

  test("concurrent edits from three clients converge", async () => {
    const t = await team();
    const c3 = await newUser(stack, "e2");
    await share(t.owner, t.project, c3, "editor");
    const cs = [
      await open(t.owner, t.project),
      await open(t.editor, t.project),
      await open(c3, t.project),
    ];
    cs.forEach((c, i) => {
      setNodeField(c.doc, appId(), ["slots", "waiting"][i % 2]!, 20 + i);
      addNode(c.doc, {
        kind: "app",
        id: "svc" + i,
        slots: 1,
        waiting: 1,
        service: { kind: "fixed", ms: 1 },
      });
    });
    await until(
      () =>
        cs.every(
          (c) =>
            nodesOf(c).length === nodesOf(cs[0]!).length &&
            nodesOf(c).length === (graph()["nodes"] as Obj[]).length + 3,
        ),
      4000,
      "convergence",
    );
    await until(
      () =>
        new Set(cs.map((c) => canonicalJson(materialize(c.doc)))).size === 1,
      4000,
      "identical documents",
    );
  });

  test("presence and cursors are relayed but never become document state", async () => {
    const t = await team();
    const [a, b] = [
      await open(t.owner, t.project),
      await open(t.editor, t.project),
    ];
    a.awareness.setLocalState({
      user: { name: "spoofed name", color: "#112233" },
      cursor: { x: 5, y: 6 },
      selection: [appId()],
    });
    const seen = await until(
      () =>
        [...b.awareness.getStates().values()].find((s) => (s as Obj)["cursor"]),
      3000,
      "cursor",
    );
    const s = seen as {
      user: { name: string; role: string };
      cursor: { x: number };
      selection: string[];
    };
    expect(s.cursor.x).toBe(5);
    expect(s.selection).toEqual([appId()]);
    expect(s.user.name).toBe("own"); // server substitutes the authenticated identity
    expect(s.user.role).toBe("owner");
    expect(JSON.stringify(materialize(b.doc))).not.toContain("cursor");
    await a.disconnect();
    await until(
      () =>
        ![...b.awareness.getStates().values()].some(
          (x) => (x as Obj)["cursor"],
        ),
      3000,
      "presence removal",
    );
  });
});

describe("authorization on the live socket", () => {
  test("a non-member cannot obtain a ticket, and a forged or replayed ticket is refused", async () => {
    const t = await team();
    expect((await ticket(t.outsider, t.project)).status).toBe(404);
    const good = (await ticket(t.owner, t.project)).json.ticket as string;
    const attempt = (tk: string) =>
      new Promise<number>((res) => {
        const ws = new WebSocket(collab.url);
        ws.onopen = () => ws.send(JSON.stringify({ type: "auth", ticket: tk }));
        ws.onclose = (e) => res(e.code);
      });
    expect(await attempt("x".repeat(43))).toBe(CLOSE.unauthorized);
    const first = new Promise<void>((res) => {
      const ws = new WebSocket(collab.url);
      ws.onopen = () => ws.send(JSON.stringify({ type: "auth", ticket: good }));
      ws.onmessage = () => (ws.close(), res());
    });
    await first;
    expect(await attempt(good)).toBe(CLOSE.unauthorized); // single use
  });

  test("a socket that never authenticates, or sends junk first, is closed", async () => {
    const closes = await Promise.all(
      [
        () => undefined,
        (ws: WebSocket) => ws.send("not json"),
        (ws: WebSocket) => ws.send(new Uint8Array([1, 2, 3])),
      ].map(
        (act) =>
          new Promise<number>((res) => {
            const ws = new WebSocket(collab.url);
            ws.onopen = () => act(ws);
            ws.onclose = (e) => res(e.code);
          }),
      ),
    );
    expect(closes[0]).toBe(CLOSE.authTimeout);
    expect(closes[1]).toBe(CLOSE.malformed);
    expect(closes[2]).toBe(CLOSE.malformed);
  }, 15000);

  test("a viewer receives the document and live updates but cannot write; the attempt is closed and audited", async () => {
    const t = await team();
    const [owner, viewer] = [
      await open(t.owner, t.project),
      await open(t.viewer, t.project),
    ];
    expect(nodesOf(viewer).length).toBeGreaterThan(0);
    setNodeField(owner.doc, appId(), "slots", 5);
    await until(
      () => nodesOf(viewer).find((n) => n["id"] === appId())?.["slots"] === 5,
      3000,
      "viewer sees live edit",
    );
    setNodeField(viewer.doc, appId(), "slots", 777); // local-only attempt
    await until(() => viewer.status === "denied", 3000, "viewer cut off");
    expect(viewer.denied).toBe(CLOSE.forbidden);
    await new Promise((r) => setTimeout(r, 200));
    expect(nodesOf(owner).find((n) => n["id"] === appId())?.["slots"]).toBe(5);
    const log = (
      await call(stack, "GET", `${t.project.base}/audit`, t.owner.token)
    ).json as { action: string }[];
    expect(log.some((e) => e.action === "collab.viewer_write")).toBe(true);
  });

  test("revoking membership disconnects the live socket and blocks reconnection", async () => {
    const t = await team();
    const [owner, editor] = [
      await open(t.owner, t.project),
      await open(t.editor, t.project),
    ];
    await call(
      stack,
      "DELETE",
      `${t.project.base}/members/${t.editor.id}`,
      t.owner.token,
    );
    await until(() => editor.status === "denied", 3000, "revocation");
    expect(editor.denied).toBe(CLOSE.revoked);
    setNodeField(editor.doc, appId(), "slots", 123);
    await new Promise((r) => setTimeout(r, 300));
    expect(nodesOf(owner).find((n) => n["id"] === appId())?.["slots"]).not.toBe(
      123,
    );
    expect((await ticket(t.editor, t.project)).status).toBe(404);
  });

  test("downgrading an editor to viewer takes effect on the open socket", async () => {
    const t = await team();
    const [owner, editor] = [
      await open(t.owner, t.project),
      await open(t.editor, t.project),
    ];
    setNodeField(editor.doc, appId(), "slots", 8);
    await until(
      () => nodesOf(owner).find((n) => n["id"] === appId())?.["slots"] === 8,
      3000,
      "editor write accepted",
    );
    await call(
      stack,
      "PATCH",
      `${t.project.base}/members/${t.editor.id}`,
      t.owner.token,
      { role: "viewer" },
    );
    await new Promise((r) => setTimeout(r, 500)); // > recheck interval
    setNodeField(editor.doc, appId(), "slots", 9);
    await until(
      () => editor.status === "denied",
      3000,
      "write after downgrade refused",
    );
    expect(nodesOf(owner).find((n) => n["id"] === appId())?.["slots"]).toBe(8);
  });

  test("logging out ends the live connection", async () => {
    const t = await team();
    const c = await open(t.editor, t.project);
    await call(stack, "POST", "/v1/auth/logout", t.editor.token);
    await until(() => c.status === "denied", 3000, "session end");
  });
});

describe("hostile input", () => {
  const raw = async (t: Awaited<ReturnType<typeof team>>) => {
    const tk = (await ticket(t.editor, t.project)).json.ticket as string;
    const ws = new WebSocket(collab.url);
    ws.binaryType = "arraybuffer";
    const closed = new Promise<number>(
      (res) => (ws.onclose = (e) => res(e.code)),
    );
    await new Promise<void>(
      (res) =>
        (ws.onopen = () => (
          ws.send(JSON.stringify({ type: "auth", ticket: tk })),
          res()
        )),
    );
    await new Promise((r) => setTimeout(r, 150));
    return { ws, closed };
  };
  const frame = (update: Uint8Array) => updateFrame(update);

  test("garbage binary, truncated frames and unknown message types close the connection", async () => {
    const t = await team();
    for (const bytes of [
      new Uint8Array([9, 9, 9, 9]),
      new Uint8Array([0, 2, 200]),
      new Uint8Array([0, 2, 3, 1, 2]),
      new Uint8Array([7]),
    ]) {
      const { ws, closed } = await raw(t);
      ws.send(bytes);
      expect(await closed).toBe(CLOSE.malformed);
    }
  });

  test("an update that adds an unexpected root type is rejected and never reaches other clients", async () => {
    const t = await team();
    const peer = await open(t.owner, t.project);
    const evil = new Y.Doc();
    evil.getMap("evil").set("k", "v");
    const { ws, closed } = await raw(t);
    ws.send(frame(Y.encodeStateAsUpdate(evil)));
    expect(await closed).toBe(CLOSE.quota);
    await new Promise((r) => setTimeout(r, 200));
    expect(peer.doc.share.has("evil")).toBe(false);
  });

  test("an update that exceeds structural limits is rejected", async () => {
    const t = await team();
    const evil = new Y.Doc();
    const nodes = evil.getMap<Y.Map<unknown>>("nodes");
    evil.transact(() => {
      for (let i = 0; i < 300; i++) nodes.set("n" + i, new Y.Map());
    });
    const { ws, closed } = await raw(t);
    ws.send(frame(Y.encodeStateAsUpdate(evil)));
    expect(await closed).toBe(CLOSE.quota);
  });

  test("an oversized frame is refused", async () => {
    const t = await team();
    const { ws, closed } = await raw(t);
    ws.send(new Uint8Array(300 * 1024));
    expect([1009, CLOSE.tooLarge]).toContain(await closed);
  });

  test("an update with unresolved dependencies is rejected", async () => {
    const t = await team();
    const src = new Y.Doc();
    src.getMap("meta").set("a", 1);
    const mid = Y.encodeStateAsUpdate(src);
    src.getMap("meta").set("b", 2);
    const later = Y.encodeStateAsUpdate(
      src,
      Y.encodeStateVector(
        (() => {
          const d = new Y.Doc();
          Y.applyUpdate(d, mid);
          return d;
        })(),
      ),
    );
    const { ws, closed } = await raw(t);
    ws.send(frame(later));
    expect([CLOSE.quota, CLOSE.malformed]).toContain(await closed);
  });

  test("awareness may not impersonate another connection's id", async () => {
    const t = await team();
    const a = await open(t.owner, t.project);
    a.awareness.setLocalState({ user: { name: "x", color: "#000000" } });
    await until(
      () =>
        collab.server.rooms
          .get(t.project.id)
          ?.awareness.getStates()
          .has(a.doc.clientID),
      3000,
      "awareness registered",
    );
    const { ws, closed } = await raw(t);
    const { encodeAwareness, MSG_AWARENESS } = await import("@archflow/collab");
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, MSG_AWARENESS);
    encoding.writeVarUint8Array(
      e,
      encodeAwareness([
        { clientId: a.doc.clientID, clock: 999, state: "null" },
      ]),
    );
    ws.send(encoding.toUint8Array(e));
    expect(await closed).toBe(CLOSE.forbidden);
    expect(
      collab.server.rooms
        .get(t.project.id)
        ?.awareness.getStates()
        .has(a.doc.clientID),
    ).toBe(true);
  });

  test("flooding updates triggers the rate limit", async () => {
    const t = await team();
    const slow = await startCollab(stack, { updatesPerSecond: 5 });
    try {
      const c = track(connect(t.editor, t.project, slow.url));
      await c.whenSynced();
      for (let i = 0; i < 80; i++) setLayout(c.doc, appId(), i, i);
      await until(
        () => c.status === "denied" || c.reconnects > 0,
        3000,
        "rate limit action",
      );
      await until(
        async () =>
          (
            (await call(stack, "GET", `${t.project.base}/audit`, t.owner.token))
              .json as { action: string }[]
          ).some((e) => e.action === "collab.rate_limited"),
        3000,
        "rate limit audit",
      );
    } finally {
      await slow.server.close();
    }
  });

  test("a flood is rejected and audited once, not once per frame already in flight", async () => {
    const t = await team();
    const slow = await startCollab(stack, { updatesPerSecond: 5 });
    try {
      const c = track(connect(t.editor, t.project, slow.url));
      await c.whenSynced();
      for (let i = 0; i < 80; i++) setLayout(c.doc, appId(), i, i);
      // The client sees the close only after the server has handled every frame sent before it, in order.
      await until(
        () => c.status === "denied" || c.reconnects > 0,
        3000,
        "rate limit action",
      );
      const rows = async () =>
        (
          (await call(stack, "GET", `${t.project.base}/audit`, t.owner.token))
            .json as { action: string }[]
        ).filter((e) => e.action === "collab.rate_limited").length;
      await until(async () => (await rows()) >= 1, 3000, "rate limit audit");
      expect(slow.server.stats["rejected"]).toBe(1);
      expect(await rows()).toBe(1);
      // Frames that arrived after the kick were not applied either: only the burst allowance got through.
      expect(slow.server.stats["applied"]).toBeLessThanOrEqual(10);
    } finally {
      await slow.server.close();
    }
  });
});
