/**
 * Bounded collaboration measurements. Report-only: the assertions guard correctness (convergence, cleanup), never speed.
 * Everything runs on ONE machine with the API, PostgreSQL, the collab service and every client sharing CPU, so
 * numbers describe this harness, not a deployment. Output: docs/collab/perf/results.json
 */
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { cases, distributedSchema, scenario } from "@archflow/contracts";
import { Distributed } from "@archflow/simulation-engine";
import {
  CollabClient,
  Y,
  applyToYjs,
  canonicalJson,
  fromYjs,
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
} from "../integration/stack.js";

const stack: Stack = inject("stack");
let collab: Awaited<ReturnType<typeof startCollab>>;
const open: CollabClient[] = [];
const FILE = "docs/collab/perf/results.json";
// Runs are split across invocations (the sandbox caps a command at 180 s); each adds to the same file.
const results: Record<string, unknown> = existsSync(FILE)
  ? (JSON.parse(readFileSync(FILE, "utf8")).results ?? {})
  : {};
beforeAll(
  async () =>
    void (collab = await startCollab(stack, {
      flushMs: 100,
      updatesPerSecond: 1000,
    })),
);
afterAll(async () => {
  open.splice(0).forEach((c) => c.destroy());
  await collab.server.close();
  mkdirSync("docs/collab/perf", { recursive: true });
  writeFileSync(
    "docs/collab/perf/results.json",
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        environment: {
          node: process.version,
          platform: platform() + " " + release(),
          cpus: cpus().length,
          cpuModel: cpus()[0]?.model,
          memGiB: +(totalmem() / 2 ** 30).toFixed(1),
          topology:
            "API (uvicorn), PostgreSQL (pgserver), collab service and all clients on one host and loopback",
        },
        results,
      },
      null,
      2,
    ) + "\n",
  );
});

const now = () => performance.now();
const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
const summary = (xs: number[]) => ({
  n: xs.length,
  p50: +pct(xs, 0.5).toFixed(2),
  p95: +pct(xs, 0.95).toFixed(2),
  max: +Math.max(...xs).toFixed(2),
  unit: "ms",
});
// the largest bundled scenario, so the document is not trivially small
const big = cases
  .map((_, i) => i)
  .sort((x, y) => scenario(y).nodes.length - scenario(x).nodes.length)[0]!;
const doc0 = () => distributedSchema.parse(scenario(big)) as unknown as Obj;
/** Resolves the moment a transaction makes `pred` true (no polling), so latencies are not quantised by a timer. */
const seen = (c: CollabClient, pred: () => boolean, ms = 5000) =>
  new Promise<void>((resolve, reject) => {
    if (pred()) return resolve();
    const t = setTimeout(() => {
      c.doc.off("afterTransaction", f);
      reject(new Error("timed out"));
    }, ms);
    const f = () => {
      if (!pred()) return;
      clearTimeout(t);
      c.doc.off("afterTransaction", f);
      resolve();
    };
    c.doc.on("afterTransaction", f);
  });
async function seeded(owner: User) {
  const p = await newProject(owner);
  const d = doc0();
  const layout = (d["nodes"] as Obj[]).map((n, i) => ({
    id: n["id"],
    x: i * 276,
    y: 0,
  }));
  await call(owner.stack, "POST", `${p.base}/versions`, owner.token, {
    document: d,
    editor: { layout },
  });
  return p;
}
const join = async (u: User, p: Project) => {
  const c = connect(u, p, collab.url);
  open.push(c);
  await c.whenSynced(8000);
  await until(() => fromYjs(c.doc), 3000, "seed");
  return c;
};
const nodes = (c: CollabClient) => fromYjs(c.doc)!.model["nodes"] as Obj[];
const setField = (c: CollabClient, i: number, k: string, v: unknown) => {
  const e = structuredClone(fromYjs(c.doc)!);
  (e.model["nodes"] as Obj[])[i]![k] = v as never;
  applyToYjs(c.doc, e);
};

describe("collaboration measurements (bounded, single host)", () => {
  test("initial load: connect to synced on a seeded document (largest bundled scenario)", async () => {
    const o = await newUser(stack, "o");
    const p = await seeded(o);
    await join(o, p); // warm the room
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = now();
      const c = connect(o, p, collab.url);
      open.push(c);
      await c.whenSynced(8000);
      times.push(now() - t);
      c.destroy();
    }
    results["initialLoad"] = {
      components: nodes(await join(o, p)).length,
      ...summary(times),
      includes: "ticket request + socket + sync",
    };
    expect(times.length).toBe(20);
  });

  test("update propagation, one writer one reader, 200 sequential field edits", async () => {
    const [a, b] = [await newUser(stack, "a"), await newUser(stack, "b")];
    const p = await seeded(a);
    await share(a, p, b, "editor");
    const [ca, cb] = [await join(a, p), await join(b, p)];
    const times: number[] = [];
    for (let i = 1; i <= 200; i++) {
      const t = now();
      const arrived = seen(cb, () => nodes(cb)[0]!["tick"] === i);
      setField(ca, 0, "tick", i);
      await arrived;
      times.push(now() - t);
    }
    results["propagation"] = {
      components: nodes(ca).length,
      edits: 200,
      ...summary(times),
      method: "event-driven, writer applyToYjs to reader transaction",
    };
  });

  test("convergence time for 2, 5, 10 and 20 simultaneous clients (each makes 5 concurrent edits)", async () => {
    const rows: unknown[] = [];
    for (const n of [2, 5, 10, 20]) {
      const owner = await newUser(stack, "o");
      const p = await seeded(owner);
      const users = [owner];
      for (let i = 1; i < n; i++) {
        const u = await newUser(stack, "u");
        expect(await share(owner, p, u, "editor")).toBe(201);
        users.push(u);
      }
      const t0 = now();
      const clients = await Promise.all(users.map((u) => join(u, p)));
      const joined = now() - t0;
      const t = now();
      clients.forEach((c, ci) => {
        for (let k = 0; k < 5; k++)
          setField(c, k % nodes(c).length, `f${ci}_${k}`, ci * 10 + k);
      });
      const expected = n * 5;
      await until(
        () => {
          const h = canonicalJson(fromYjs(clients[0]!.doc));
          const fields = nodes(clients[0]!).reduce(
            (s, x) =>
              s + Object.keys(x).filter((k) => /^f\d+_\d+$/.test(k)).length,
            0,
          );
          return (
            fields === expected &&
            clients.every((c) => canonicalJson(fromYjs(c.doc)) === h)
          );
        },
        20000,
        `${n} clients converge`,
      );
      rows.push({
        clients: n,
        joinAllMs: +joined.toFixed(1),
        convergeMs: +(now() - t).toFixed(1),
        editsMerged: expected,
      });
      clients.forEach((c) => c.destroy());
    }
    results["convergenceByClientCount"] = rows;
  });

  test("reconnection: drop the socket, time to synced (20 trials)", async () => {
    const a = await newUser(stack, "a");
    const p = await seeded(a);
    const c = await join(a, p);
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = now();
      c.drop();
      await until(() => c.status !== "synced", 2000, "drop seen");
      await until(() => c.status === "synced", 8000, "resynced");
      times.push(now() - t);
    }
    results["reconnection"] = summary(times);
  });

  test("offline reconciliation: 100 edits made offline reach a peer after reconnect", async () => {
    const [a, b] = [await newUser(stack, "a"), await newUser(stack, "b")];
    const p = await seeded(a);
    await share(a, p, b, "editor");
    const [ca, cb] = [await join(a, p), await join(b, p)];
    await ca.disconnect();
    for (let i = 0; i < 100; i++) setField(ca, i % 5, `off${i}`, i);
    const t = now();
    ca.connect();
    await until(
      () =>
        nodes(cb).reduce(
          (s, x) =>
            s + Object.keys(x).filter((k) => k.startsWith("off")).length,
          0,
        ) === 100,
      10000,
      "offline edits arrive",
    );
    results["offlineReconciliation"] = {
      offlineEdits: 100,
      reconcileMs: +(now() - t).toFixed(1),
    };
  });

  test("CRDT growth: encoded size after repeated edits to one field and after compaction-equivalent re-encode", async () => {
    const a = await newUser(stack, "a");
    const p = await seeded(a);
    const c = await join(a, p);
    const rows: unknown[] = [];
    let done = 0;
    for (const target of [0, 100, 1000, 5000]) {
      for (; done < target; done++) setField(c, 0, "tick", done);
      const full = Y.encodeStateAsUpdate(c.doc).byteLength;
      const fresh = new Y.Doc();
      Y.applyUpdate(fresh, Y.encodeStateAsUpdate(c.doc));
      rows.push({
        edits: target,
        encodedBytes: full,
        reencodedBytes: Y.encodeStateAsUpdate(fresh).byteLength,
        materializedBytes: JSON.stringify(fromYjs(c.doc)).length,
      });
    }
    // add/delete churn leaves Yjs tombstones even though live content is unchanged
    const node = nodes(c)[1]!;
    const base = Y.encodeStateAsUpdate(c.doc).byteLength;
    const churn: unknown[] = [];
    for (let i = 1; i <= 1000; i++) {
      const e = structuredClone(fromYjs(c.doc)!);
      (e.model["nodes"] as Obj[]).push({ ...node, id: "tmp" });
      e.layout.push({ id: "tmp", x: 0, y: 0 });
      applyToYjs(c.doc, e);
      const f = structuredClone(fromYjs(c.doc)!);
      f.model["nodes"] = (f.model["nodes"] as Obj[]).filter(
        (n) => n["id"] !== "tmp",
      );
      f.layout = f.layout.filter((p) => p.id !== "tmp");
      applyToYjs(c.doc, f);
      if (i % 250 === 0)
        churn.push({
          cycles: i,
          extraBytes: Y.encodeStateAsUpdate(c.doc).byteLength - base,
        });
    }
    results["crdtGrowth"] = {
      note: "5000 sequential edits to one field; 1000 add/delete cycles of one node. Server-enforced limit per document: 2 MiB",
      rows,
      addDeleteChurn: churn,
    };
    expect((rows[3] as { encodedBytes: number }).encodedBytes).toBeLessThan(
      2 * 1024 * 1024,
    );
  });

  test("snapshot persistence and database read paths (HTTP, loopback)", async () => {
    const a = await newUser(stack, "a");
    const p = await seeded(a);
    const c = await join(a, p);
    const flush: number[] = [];
    for (let i = 0; i < 30; i++) {
      const before = collab.server.stats["persisted"] ?? 0;
      const t = now();
      setField(c, 0, "tick", i);
      await until(
        () => (collab.server.stats["persisted"] ?? 0) > before,
        3000,
        "persisted",
      );
      flush.push(now() - t);
    }
    const timed = async (f: () => Promise<unknown>, n = 20) => {
      const xs: number[] = [];
      for (let i = 0; i < n; i++) {
        const t = now();
        await f();
        xs.push(now() - t);
      }
      return summary(xs);
    };
    for (let i = 0; i < 60; i++)
      await call(stack, "POST", `${p.base}/versions`, a.token, {
        document: { ...doc0(), seed: i + 1 },
      });
    results["persistence"] = {
      editToDurableMs: summary(flush),
      note: "includes the configured 100 ms debounce (flushMs) plus the append round trip to PostgreSQL",
      versionsListed: 61,
      listVersionsMs: await timed(() =>
        call(stack, "GET", `${p.base}/versions`, a.token),
      ),
      readHeadVersionMs: await timed(() =>
        call(stack, "GET", `${p.base}/versions`, a.token).then((r) =>
          call(stack, "GET", `${p.base}/versions/${r.json[0].id}`, a.token),
        ),
      ),
      listProjectsMs: await timed(() =>
        call(stack, "GET", `/v1/workspaces/${a.workspace}/projects`, a.token),
      ),
    };
  });

  test("connection cleanup and service memory after 20 clients churn", async () => {
    const owner = await newUser(stack, "o");
    const p = await seeded(owner);
    const users = [owner];
    for (let i = 1; i < 20; i++) {
      const u = await newUser(stack, "u");
      await share(owner, p, u, "editor");
      users.push(u);
    }
    const base = process.memoryUsage();
    for (let round = 0; round < 3; round++) {
      const cs = await Promise.all(users.map((u) => join(u, p)));
      cs.forEach((c, i) => setField(c, i % 5, "m" + round, i));
      await new Promise((r) => setTimeout(r, 200));
      cs.forEach((c) => c.destroy());
    }
    await until(
      async () =>
        (await (await fetch(`http://127.0.0.1:${collab.port}/healthz`)).json())
          .connections === 0,
      8000,
      "no connections left",
    );
    const after = process.memoryUsage();
    results["churn"] = {
      clients: 20,
      rounds: 3,
      connectionsAfter: 0,
      heapUsedDeltaMiB: +((after.heapUsed - base.heapUsed) / 2 ** 20).toFixed(
        1,
      ),
      rssDeltaMiB: +((after.rss - base.rss) / 2 ** 20).toFixed(1),
      caveat:
        "the service runs inside the test process together with all clients; this is an upper bound for the service, not a measurement of it",
    };
  });

  test("simulation responsiveness while another client floods edits (same process, so pessimistic)", async () => {
    const [a, b] = [await newUser(stack, "a"), await newUser(stack, "b")];
    const p = await seeded(a);
    await share(a, p, b, "editor");
    const [ca, cb] = [await join(a, p), await join(b, p)];
    const g = doc0();
    // Chunked like the browser Worker: batch, then yield, so collaboration traffic interleaves with the run.
    const run = async () => {
      const sim = new Distributed(structuredClone(g));
      const t = now();
      while (!sim.inspect().reason) {
        sim.batch(1024);
        await new Promise((r) => setImmediate(r));
      }
      return { ms: now() - t, digest: canonicalJson(sim.result()) };
    };
    await run();
    const quiet = [];
    for (let i = 0; i < 5; i++) quiet.push(await run());
    let stop = false;
    const flood = (async () => {
      let i = 0;
      while (!stop) {
        setField(cb, 0, "flood", i++);
        await new Promise((r) => setTimeout(r, 2));
      }
      return i;
    })();
    const busy = [];
    for (let i = 0; i < 5; i++) busy.push(await run());
    stop = true;
    const edits = await flood;
    await until(
      () => nodes(ca)[0]!["flood"] !== undefined,
      3000,
      "flood visible",
    );
    expect(new Set([...quiet, ...busy].map((r) => r.digest)).size).toBe(1); // isolation: identical results
    results["simulationDuringEdits"] = {
      quietMs: summary(quiet.map((r) => r.ms)),
      withEditFloodMs: summary(busy.map((r) => r.ms)),
      resultsIdentical: true,
      floodEdits: edits,
      note: "engine run in 1024-event batches yielding to the event loop, sharing it with the collab service and every client; the browser runs the engine in a Worker, so UI-thread responsiveness is NOT measured here",
    };
  });
});
