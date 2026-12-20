import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  inject,
  test,
} from "vitest";
import { distributedSchema, scenario } from "@archflow/contracts";
import {
  CollabClient,
  LOCAL,
  applyToYjs,
  canonicalJson,
  createUndo,
  fingerprint,
  fromYjs,
  replay,
  verifyArchive,
  type Obj,
} from "@archflow/collab";
import {
  call,
  connect,
  newProject,
  newUser,
  share,
  startCollab,
  until,
  type Project,
  type Stack,
  type User,
} from "./stack.js";

const stack: Stack = inject("stack");
let collab: Awaited<ReturnType<typeof startCollab>>;
const clients: CollabClient[] = [];
beforeAll(async () => void (collab = await startCollab(stack)));
afterEach(() => void clients.splice(0).forEach((c) => c.destroy()));
afterAll(() => collab.server.close());

const open = (u: User, p: Project) => {
  const c = connect(u, p, collab.url);
  clients.push(c);
  return c;
};
const document = () => distributedSchema.parse(scenario(0)) as unknown as Obj;
async function seeded(owner: User) {
  const p = await newProject(owner);
  const doc = document();
  const layout = (doc["nodes"] as Obj[]).map((n, i) => ({
    id: n["id"],
    x: i * 276,
    y: 0,
  }));
  const v = await call(owner.stack, "POST", `${p.base}/versions`, owner.token, {
    document: doc,
    editor: { layout },
  });
  expect(v.status).toBe(201);
  return { p, doc, version: v.json as { id: string } };
}
const nodes = (c: CollabClient) => fromYjs(c.doc)!.model["nodes"] as Obj[];

describe("the editor binding over real services", () => {
  test("two editors edit different fields of one component and add components concurrently; both converge", async () => {
    const [a, b] = [await newUser(stack, "a"), await newUser(stack, "b")];
    const { p } = await seeded(a);
    await share(a, p, b, "editor");
    const ca = open(a, p),
      cb = open(b, p);
    await Promise.all([ca.whenSynced(), cb.whenSynced()]);
    await until(
      () => fromYjs(ca.doc) && fromYjs(cb.doc),
      3000,
      "seeded documents",
    );
    const app = nodes(ca).findIndex((n) => n["kind"] === "app");
    const ea = structuredClone(fromYjs(ca.doc)!),
      eb = structuredClone(fromYjs(cb.doc)!);
    (ea.model["nodes"] as Obj[])[app]!["slots"] = 33;
    (eb.model["nodes"] as Obj[])[app]!["service"] = { kind: "fixed", ms: 77 };
    (eb.model["nodes"] as Obj[]).push({
      ...(eb.model["nodes"] as Obj[])[app]!,
      id: "app-extra",
    });
    eb.layout.push({ id: "app-extra", x: 900, y: 0 });
    applyToYjs(ca.doc, ea);
    applyToYjs(cb.doc, eb);
    await until(
      () =>
        canonicalJson(fromYjs(ca.doc)) === canonicalJson(fromYjs(cb.doc)) &&
        nodes(ca).length === (document()["nodes"] as Obj[]).length + 1,
      5000,
      "convergence",
    );
    const m = nodes(ca)[app]!;
    expect(m["slots"]).toBe(33);
    expect(m["service"]).toEqual({ kind: "fixed", ms: 77 });
    expect(nodes(ca).some((n) => n["id"] === "app-extra")).toBe(true);
  });

  test("undo on one client does not revert the other client's later edit", async () => {
    const [a, b] = [await newUser(stack, "a"), await newUser(stack, "b")];
    const { p } = await seeded(a);
    await share(a, p, b, "editor");
    const ca = open(a, p),
      cb = open(b, p);
    await Promise.all([ca.whenSynced(), cb.whenSynced()]);
    await until(() => fromYjs(ca.doc) && fromYjs(cb.doc), 3000, "seed");
    const undo = createUndo(ca.doc);
    const app = nodes(ca).findIndex((n) => n["kind"] === "app");
    const ea = structuredClone(fromYjs(ca.doc)!);
    (ea.model["nodes"] as Obj[])[0]!["label"] = "from-a";
    applyToYjs(ca.doc, ea, LOCAL);
    undo.stopCapturing();
    await until(
      () => nodes(cb)[0]!["label"] === "from-a",
      3000,
      "a's edit at b",
    );
    const eb = structuredClone(fromYjs(cb.doc)!);
    (eb.model["nodes"] as Obj[])[app]!["slots"] = 61;
    applyToYjs(cb.doc, eb, LOCAL);
    await until(() => nodes(ca)[app]!["slots"] === 61, 3000, "b's edit at a");
    undo.undo();
    await until(
      () => nodes(cb)[0]!["label"] === undefined,
      3000,
      "undo propagates",
    );
    expect(nodes(ca)[app]!["slots"]).toBe(61);
    expect(nodes(cb)[app]!["slots"]).toBe(61);
  });

  test("a viewer's edit through the binding never reaches an editor, and the viewer is cut off", async () => {
    const [a, v] = [await newUser(stack, "a"), await newUser(stack, "v")];
    const { p } = await seeded(a);
    await share(a, p, v, "viewer");
    const ca = open(a, p),
      cv = open(v, p);
    await Promise.all([ca.whenSynced(), cv.whenSynced()]);
    await until(() => fromYjs(ca.doc) && fromYjs(cv.doc), 3000, "seed");
    const ev = structuredClone(fromYjs(cv.doc)!);
    (ev.model["nodes"] as Obj[])[0]!["label"] = "forged";
    applyToYjs(cv.doc, ev);
    await until(() => cv.status === "denied", 4000, "viewer cut off");
    expect(nodes(ca)[0]!["label"]).toBeUndefined();
  });
});

describe("archives hold client-submitted results; replay is what verifies them", () => {
  async function archive(
    owner: User,
    p: Project,
    versionId: string,
    doc: Obj,
    fp?: string,
  ) {
    const result = await replay(doc);
    const payload = {
      manifest: doc,
      result,
      fingerprint: fp ?? (await fingerprint(result)),
      engine: "distributed-v2.1",
    };
    return call(owner.stack, "POST", `${p.base}/archives`, owner.token, {
      version_id: versionId,
      title: "run",
      kind: "experiment",
      engine: "distributed-v2.1",
      seeds: [Number(doc["seed"])],
      payload,
    });
  }

  test("an honest archive survives storage (JSONB) and replays to the same fingerprint", async () => {
    const a = await newUser(stack, "a");
    const { p, doc, version } = await seeded(a);
    const r = await archive(a, p, version.id, doc);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({
      trust: "client-submitted",
      manifest_bound: true,
      revision_status: "current",
    });
    const stored = await call(
      stack,
      "GET",
      `${p.base}/archives/${r.json.id}`,
      a.token,
    );
    expect(await verifyArchive(stored.json.payload)).toMatchObject({
      state: "verified",
    });
  });

  test("a fabricated fingerprint is stored but fails replay", async () => {
    const a = await newUser(stack, "a");
    const { p, doc, version } = await seeded(a);
    const r = await archive(a, p, version.id, doc, "f".repeat(64));
    expect(r.status).toBe(201); // the database cannot know
    expect(r.json.trust).toBe("client-submitted");
    const stored = await call(
      stack,
      "GET",
      `${p.base}/archives/${r.json.id}`,
      a.token,
    );
    expect(await verifyArchive(stored.json.payload)).toMatchObject({
      state: "mismatch",
    });
  });

  test("a forged result under an honest fingerprint is caught: the stored result must match its fingerprint", async () => {
    const a = await newUser(stack, "a");
    const { p, doc, version } = await seeded(a);
    const honest = await replay(doc);
    const payload = {
      manifest: doc,
      result: { ...honest, forged: 1 },
      fingerprint: await fingerprint(honest),
      engine: "distributed-v2.1",
    };
    const r = await call(stack, "POST", `${p.base}/archives`, a.token, {
      version_id: version.id,
      title: "x",
      kind: "experiment",
      engine: "distributed-v2.1",
      seeds: [1],
      payload,
    });
    expect(r.status).toBe(201); // the server stores it, labelled client-submitted
    const stored = await call(
      stack,
      "GET",
      `${p.base}/archives/${r.json.id}`,
      a.token,
    );
    expect(await verifyArchive(stored.json.payload)).toMatchObject({
      state: "mismatch",
    });
  });

  test("an unauthorised user cannot list or read archives, and editors elsewhere cannot forge a project id", async () => {
    const [a, stranger] = [
      await newUser(stack, "a"),
      await newUser(stack, "s"),
    ];
    const { p, doc, version } = await seeded(a);
    const r = await archive(a, p, version.id, doc);
    expect(
      (await call(stack, "GET", `${p.base}/archives`, stranger.token)).status,
    ).toBe(404);
    expect(
      (
        await call(
          stack,
          "GET",
          `${p.base}/archives/${r.json.id}`,
          stranger.token,
        )
      ).status,
    ).toBe(404);
    const other = await seeded(stranger);
    const forged = `/v1/workspaces/${stranger.workspace}/projects/${p.id}/archives/${r.json.id}`;
    expect((await call(stack, "GET", forged, stranger.token)).status).toBe(404);
    expect(
      (
        await call(
          stack,
          "GET",
          `${other.p.base}/archives/${r.json.id}`,
          stranger.token,
        )
      ).status,
    ).toBe(404);
  });
});
