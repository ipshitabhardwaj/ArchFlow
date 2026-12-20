import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  inject,
  test,
} from "vitest";
import { parseGraph, scenario } from "@archflow/contracts";
import { Distributed } from "@archflow/simulation-engine";
import {
  CollabClient,
  Y,
  addNode,
  canonicalJson,
  createDoc,
  materialize,
  setNodeField,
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
const clients: CollabClient[] = [];
const servers: { close(): Promise<void> }[] = [];

beforeAll(async () => {
  collab = await startCollab(stack);
});
afterEach(() => {
  clients.splice(0).forEach((c) => c.destroy());
});
afterAll(async () => {
  for (const s of servers) await s.close().catch(() => undefined);
  await collab.server.close();
});

const graph = () => JSON.parse(JSON.stringify(scenario(0))) as Obj;
const nodes = (c: { doc: Y.Doc }) =>
  (materialize(c.doc)?.model["nodes"] as Obj[] | undefined) ?? [];
const slots = (c: { doc: Y.Doc }, id = appId) =>
  nodes(c).find((n) => n["id"] === id)?.["slots"];
const appId = String(
  (graph()["nodes"] as Obj[]).find((n) => n["kind"] === "app")!["id"],
);

async function pair() {
  const [owner, editor] = await Promise.all([
    newUser(stack, "own"),
    newUser(stack, "edi"),
  ]);
  const project = await newProject(owner);
  await call(stack, "POST", `${project.base}/versions`, owner.token, {
    document: graph(),
  });
  await share(owner, project, editor, "editor");
  return { owner, editor, project };
}
const open = async (u: User, p: Project, url = collab.url) => {
  const c = connect(u, p, url);
  clients.push(c);
  await c.whenSynced();
  return c;
};
const loadInternal = async (p: Project) =>
  (await (
    await fetch(`${stack.api}/internal/v1/projects/${p.id}/ydoc`, {
      headers: { "x-internal-secret": stack.secret },
    })
  ).json()) as {
    snapshot: string | null;
    updates: unknown[];
  };

describe("offline editing and reconnection", () => {
  test("edits made while explicitly offline merge with concurrent remote edits on reconnect", async () => {
    const { owner, editor, project } = await pair();
    const [a, b] = [await open(owner, project), await open(editor, project)];
    await a.disconnect();
    setNodeField(a.doc, appId, "slots", 31); // offline
    addNode(a.doc, {
      kind: "app",
      id: "offlineNode",
      slots: 1,
      waiting: 1,
      service: { kind: "fixed", ms: 1 },
    });
    setNodeField(b.doc, appId, "waiting", 77); // concurrent, online
    await until(() => nodes(a).length < nodes(b).length + 1, 100, "noop").catch(
      () => undefined,
    );
    a.connect();
    await a.whenSynced();
    await until(
      () =>
        canonicalJson(materialize(a.doc)) === canonicalJson(materialize(b.doc)),
      4000,
      "convergence",
    );
    const n = nodes(b).find((x) => x["id"] === appId)!;
    expect(n["slots"]).toBe(31);
    expect(n["waiting"]).toBe(77);
    expect(nodes(b).some((x) => x["id"] === "offlineNode")).toBe(true);
  });

  test("an abrupt network drop reconnects automatically, preserving edits made while offline", async () => {
    const { owner, editor, project } = await pair();
    const [a, b] = [await open(owner, project), await open(editor, project)];
    a.drop();
    await until(
      () => a.status === "offline" || a.status === "connecting",
      2000,
      "offline status",
    );
    setNodeField(a.doc, appId, "slots", 44);
    await a.whenSynced(6000);
    expect(a.reconnects).toBeGreaterThan(0);
    await until(() => slots(b) === 44, 4000, "peer sees offline edit");
  });

  test("a document persisted locally (as IndexedDB would) is merged into the shared one on first connect", async () => {
    const { owner, editor, project } = await pair();
    const b = await open(editor, project);
    const local = createDoc();
    const seedFromServer = Y.encodeStateAsUpdate(b.doc);
    Y.applyUpdate(local, seedFromServer); // previously synced state
    setNodeField(local, appId, "slots", 61); // edited offline, then app closed
    const persisted = Y.encodeStateAsUpdate(local);
    const restored = createDoc();
    Y.applyUpdate(restored, persisted); // app reopened: new Y.Doc, new clientID semantics preserved by content
    const c = new CollabClient({
      url: collab.url,
      minDelayMs: 30,
      getTicket: async () => (await ticket(owner, project)).json.ticket,
      doc: restored,
    });
    clients.push(c);
    c.connect();
    await c.whenSynced();
    await until(() => slots(b) === 61, 4000, "restored edit reaches peer");
  });

  test("duplicate delivery is idempotent; out-of-order delivery is refused without corrupting the document", async () => {
    const { owner, editor, project } = await pair();
    const peer = await open(owner, project);
    const tk = (await ticket(editor, project)).json.ticket as string;
    const ws = new WebSocket(collab.url);
    ws.binaryType = "arraybuffer";
    const closed = new Promise<number>(
      (res) => (ws.onclose = (e) => res(e.code)),
    );
    const sv = new Promise<Uint8Array>(
      (res) =>
        (ws.onmessage = (e) => res(new Uint8Array(e.data as ArrayBuffer))),
    );
    await new Promise<void>(
      (res) =>
        (ws.onopen = () => (
          ws.send(JSON.stringify({ type: "auth", ticket: tk })),
          res()
        )),
    );
    await sv;
    const mirror = createDoc();
    Y.applyUpdate(mirror, Y.encodeStateAsUpdate(peer.doc));
    const updates: Uint8Array[] = [];
    mirror.on("update", (u: Uint8Array) => updates.push(u));
    setNodeField(mirror, appId, "slots", 5);
    setNodeField(mirror, appId, "slots", 6);
    setNodeField(mirror, appId, "slots", 7);
    ws.send(updateFrame(updates[0]!));
    ws.send(updateFrame(updates[0]!)); // duplicate
    ws.send(updateFrame(updates[1]!));
    await until(() => slots(peer) === 6, 3000, "first two applied once");
    expect(nodes(peer).length).toBe(nodes({ doc: mirror }).length);
    ws.send(updateFrame(updates[2]!));
    await until(() => slots(peer) === 7, 3000, "third applied");
    // now a gap: an update that depends on one the server has never seen
    const gap = createDoc();
    Y.applyUpdate(gap, Y.encodeStateAsUpdate(mirror));
    setNodeField(gap, appId, "slots", 8);
    setNodeField(gap, appId, "slots", 9);
    const gapUpdates: Uint8Array[] = [];
    const sv0 = Y.encodeStateVector(gap);
    void sv0;
    const g2 = createDoc();
    Y.applyUpdate(g2, Y.encodeStateAsUpdate(gap));
    g2.on("update", (u: Uint8Array) => gapUpdates.push(u));
    setNodeField(g2, appId, "slots", 10);
    setNodeField(g2, appId, "slots", 11);
    ws.send(updateFrame(gapUpdates[1]!)); // skips gapUpdates[0]
    expect(await closed).toBeGreaterThanOrEqual(4400);
    expect(slots(peer)).toBe(7);
  });
});

describe("server restart and persistence", () => {
  test("a graceful restart loses nothing and clients reconnect on their own", async () => {
    const { owner, editor, project } = await pair();
    const first = await startCollab(stack, { flushMs: 40 });
    servers.push(first.server);
    const port = first.port;
    const a = await open(owner, project, first.url);
    setNodeField(a.doc, appId, "slots", 90);
    await until(
      async () => (await loadInternal(project)).updates.length > 0,
      3000,
      "flushed",
    );
    await first.server.close();
    const second = await startCollab(stack, { port });
    servers.push(second.server);
    await a.whenSynced(8000).catch(() => undefined);
    await until(() => a.status === "synced", 8000, "client reconnected");
    const fresh = await open(editor, project, second.url);
    expect(slots(fresh)).toBe(90);
    expect(canonicalJson(materialize(fresh.doc))).toBe(
      canonicalJson(materialize(a.doc)),
    );
  });

  test("after a crash, edits made in the unflushed window are recovered from the still-connected client", async () => {
    const { owner, editor, project } = await pair();
    const first = await startCollab(stack, { flushMs: 5000 }); // long debounce: edits are in memory only
    const port = first.port;
    const a = await open(owner, project, first.url);
    setNodeField(a.doc, appId, "slots", 17);
    await new Promise((r) => setTimeout(r, 150));
    expect((await loadInternal(project)).updates.length).toBe(0); // nothing persisted yet
    await first.server.abort();
    const second = await startCollab(stack, { port });
    servers.push(second.server);
    await until(
      () => a.status === "synced",
      8000,
      "client reconnected after crash",
    );
    const fresh = await open(editor, project, second.url);
    await until(
      () => slots(fresh) === 17,
      4000,
      "edit recovered from client state",
    );
  });

  test("compaction keeps the persisted state equal to the live state", async () => {
    const { owner, editor, project } = await pair();
    const s = await startCollab(stack, { flushMs: 30, compactUpdates: 3 });
    servers.push(s.server);
    const a = await open(owner, project, s.url);
    for (let i = 1; i <= 9; i++) {
      setNodeField(a.doc, appId, "slots", i);
      await new Promise((r) => setTimeout(r, 90));
    }
    await until(
      async () => (await loadInternal(project)).snapshot !== null,
      3000,
      "snapshot written",
    );
    const stored = await loadInternal(project);
    expect(stored.updates.length).toBeLessThan(9);
    await s.server.close();
    const s2 = await startCollab(stack);
    servers.push(s2.server);
    const fresh = await open(editor, project, s2.url);
    expect(slots(fresh)).toBe(9);
    expect(canonicalJson(materialize(fresh.doc))).toBe(
      canonicalJson(materialize(a.doc)),
    );
  });

  test("repeated connect and disconnect leaves no connections or awareness behind", async () => {
    const { owner, project } = await pair();
    const s = await startCollab(stack);
    servers.push(s.server);
    for (let i = 0; i < 25; i++) {
      const c = connect(owner, project, s.url);
      await c.whenSynced();
      c.awareness.setLocalState({ cursor: { x: i, y: i } });
      await c.disconnect();
      c.destroy();
    }
    const room = s.server.rooms.get(project.id)!;
    await until(() => room.conns.size === 0, 3000, "connections closed");
    expect([...room.awareness.getStates().keys()]).toEqual([]);
  });
});

describe("snapshots, versions and simulation isolation", () => {
  test("two independent replicas freeze identical snapshots, and the server stores them as versions with equal hashes", async () => {
    const { owner, editor, project } = await pair();
    const [a, b] = [await open(owner, project), await open(editor, project)];
    setNodeField(a.doc, appId, "slots", 12);
    await until(() => slots(b) === 12, 3000, "sync");
    const ma = materialize(a.doc)!,
      mb = materialize(b.doc)!;
    expect(canonicalJson(ma)).toBe(canonicalJson(mb));
    const post = (m: typeof ma, u: User) =>
      call(stack, "POST", `${project.base}/versions`, u.token, {
        document: m.model,
        editor: m.editor,
      });
    const [v1, v2] = [await post(ma, owner), await post(mb, editor)];
    expect(v1.status).toBe(201);
    expect(v2.status).toBe(201);
    expect(v1.json.content_hash).toBe(v2.json.content_hash);
    const stored = (
      await call(
        stack,
        "GET",
        `${project.base}/versions/${v1.json.id}`,
        owner.token,
      )
    ).json;
    expect(canonicalJson(stored.document)).toBe(canonicalJson(ma.model));
  });

  test("a running simulation is unaffected by concurrent edits, and edits mark earlier archives superseded", async () => {
    const { owner, editor, project } = await pair();
    const [a, b] = [await open(owner, project), await open(editor, project)];
    const draft = materialize(a.doc)!;
    const snapshot = parseGraph(JSON.stringify(draft.model));
    const baseline = JSON.stringify(
      new Distributed(structuredClone(snapshot)).run(),
    );
    const engine = new Distributed(snapshot); // constructed from the frozen snapshot
    setNodeField(b.doc, appId, "slots", 1); // edits land after the engine exists
    setNodeField(b.doc, appId, "service", { kind: "fixed", ms: 500 });
    await until(() => slots(a) === 1, 3000, "edits arrive");
    const during = JSON.stringify(engine.run());
    expect(during).toBe(baseline); // identical to the run on the untouched snapshot
    const changed = parseGraph(JSON.stringify(materialize(a.doc)!.model));
    expect(JSON.stringify(new Distributed(changed).run())).not.toBe(baseline); // the edit is real

    const v1 = await call(
      stack,
      "POST",
      `${project.base}/versions`,
      owner.token,
      { document: draft.model, message: "baseline" },
    );
    const archive = await call(
      stack,
      "POST",
      `${project.base}/archives`,
      owner.token,
      {
        version_id: v1.json.id,
        title: "baseline run",
        kind: "experiment",
        engine: "distributed-v2.1",
        seeds: [(snapshot as { seed: number }).seed],
        payload: { result: JSON.parse(baseline) },
      },
    );
    expect(archive.status).toBe(201);
    expect(archive.json.revision_status).toBe("current");
    await call(stack, "POST", `${project.base}/versions`, owner.token, {
      document: materialize(a.doc)!.model,
      message: "after edits",
    });
    const later = (
      await call(
        stack,
        "GET",
        `${project.base}/archives/${archive.json.id}`,
        editor.token,
      )
    ).json;
    expect(later.revision_status).toBe("superseded");
    expect(later.version_hash).toBe(v1.json.content_hash);
    // JSONB does not preserve key order, so compare values, not text.
    expect(later.payload.result).toEqual(JSON.parse(baseline));
  });

  test("the server accepts only structurally valid documents; semantic validity is gated by the contract parser before execution", async () => {
    const { owner, editor, project } = await pair();
    const a = await open(owner, project);
    const model = materialize(a.doc)!.model;
    const extra = { ...model, surprise: 1 };
    expect(
      (
        await call(stack, "POST", `${project.base}/versions`, editor.token, {
          document: extra,
        })
      ).status,
    ).toBe(422);
    // Structurally valid but semantically empty: JSON Schema cannot express graph rules (ADR 001, 007).
    const empty = { ...model, nodes: [], edges: [] };
    expect(() => parseGraph(JSON.stringify(empty))).toThrow(); // the gate every run passes through
    expect(
      (
        await call(stack, "POST", `${project.base}/versions`, editor.token, {
          document: empty,
        })
      ).status,
    ).toBe(201);
  });
});
