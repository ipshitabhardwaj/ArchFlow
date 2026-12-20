// Docker persistence verification for the Compose stack. Non-destructive: it never runs `down`, never passes `-v`,
// never touches `.env`, never sets or regenerates secrets (Compose reads your `.env` itself), and only ADDS clearly
// labelled test data (three new users and one project named "persistence-check ...").
//
//   node scripts/compose-persistence.mjs all        seed, graceful stop, start, verify  (the normal run)
//   node scripts/compose-persistence.mjs seed       create the data, write .persistence-state.json
//   node scripts/compose-persistence.mjs verify     read-only checks against the state file (repeatable)
//   options: --base http://127.0.0.1:8080
//
// Needs `pnpm build` first (it imports the built contracts, simulation engine and collaboration packages) and a
// running stack (`docker compose up --build --wait`). Exit code 0 = every check passed, 1 = a check failed,
// 2 = could not run (stack unreachable, no state file). Only an actual execution of this script is evidence.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  CollabClient,
  applyToYjs,
  canonicalJson,
  ENGINE,
  fingerprint,
  fromYjs,
  replay,
  setNodeField,
} from "@archflow/collab";
import { waitReady } from "./readiness.mjs";
import { distributedSchema, parseGraph, scenario } from "@archflow/contracts";

const args = process.argv.slice(2);
const mode = args.find((a) => !a.startsWith("--")) ?? "all";
const opt = (k, d) => {
  const i = args.indexOf("--" + k);
  return i >= 0 ? args[i + 1] : d;
};
const BASE = opt("base", "http://127.0.0.1:8080");
const STATE = ".persistence-state.json";
const { WebSocket: WS } = createRequire(
  new URL("../services/collab/package.json", import.meta.url),
)("ws");
class Socket extends WS {
  constructor(url) {
    super(url, { headers: { origin: BASE } });
  }
}

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail });
  console.log(
    (ok ? "PASS " : "FAIL ") + name + (detail ? "  [" + detail + "]" : ""),
  );
  return !!ok;
};
const fatal = (msg) => {
  console.error("CANNOT RUN: " + msg);
  process.exit(2);
};
const dc = (...a) => {
  console.log("$ docker compose " + a.join(" "));
  const r = spawnSync("docker", ["compose", ...a], { stdio: "inherit" });
  if (r.status !== 0) fatal("docker compose " + a.join(" ") + " failed");
};
const volumeCreated = () => {
  const r = spawnSync(
    "docker",
    ["volume", "inspect", "archflow_pgdata", "--format", "{{.CreatedAt}}"],
    { encoding: "utf8" },
  );
  return r.status === 0 ? r.stdout.trim() : null;
};

// A browser-like client: cookie session + the CSRF header. Cookies are kept so `verify` can reuse a pre-restart session.
class Session {
  constructor(cookie = "") {
    this.cookie = cookie;
  }
  async call(method, path, body) {
    const res = await fetch(BASE + "/api" + path, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" ? { "x-requested-with": "archflow" } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, json };
  }
}
const connect = (session, base) =>
  new CollabClient({
    url: BASE.replace("http", "ws") + "/collab/ws",
    WebSocketImpl: Socket,
    getTicket: async () => {
      const r = await session.call("POST", base + "/collab-ticket", {});
      if (r.status !== 201)
        throw Object.assign(new Error("ticket " + r.status), {
          status: r.status,
        });
      return r.json.ticket;
    },
  });
const until = async (f, what, ms = 20000) => {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("timed out waiting for: " + what);
    await new Promise((r) => setTimeout(r, 100));
  }
};
const canon = (v) => canonicalJson(v);

async function ready() {
  const r = await waitReady({
    endpoints: [BASE + "/", BASE + "/api/readyz"],
    timeoutMs: Number(opt("ready-timeout", "120")) * 1000,
    log: console.log,
  });
  if (!r.ok)
    fatal(
      `the stack did not become ready at ${BASE} within the bound (${r.attempts} attempts, ${r.elapsedMs} ms):\n  ` +
        r.report.join("\n  ") +
        "\n  Start it with: docker compose up --build --wait. Inspect with: docker compose ps, docker compose logs --tail 80",
    );
  if (r.attempts > 1)
    console.log(`  ready after ${r.attempts} attempts (${r.elapsedMs} ms)`);
}

async function seed() {
  await ready();
  const run = randomBytes(4).toString("hex");
  const password = "persistence check " + randomBytes(9).toString("base64url");
  const people = {};
  for (const role of ["owner", "editor", "viewer"]) {
    const email = `persist-${role}-${run}@example.com`;
    const s = new Session();
    const reg = await s.call("POST", "/v1/auth/register", {
      email,
      password,
      display_name: `persist ${role}`,
    });
    if (reg.status !== 201)
      fatal(`register ${role}: ${reg.status} ${JSON.stringify(reg.json)}`);
    const login = await s.call("POST", "/v1/auth/login", { email, password });
    if (login.status !== 200) fatal(`login ${role}: ${login.status}`);
    people[role] = { email, session: s, id: login.json.id };
  }
  check("registration and login of three users", true);
  const o = people.owner.session;
  const ws = (await o.call("GET", "/v1/workspaces")).json[0].id;
  const created = await o.call("POST", `/v1/workspaces/${ws}/projects`, {
    name: `persistence-check ${run}`,
  });
  check(
    "owner creates a project in their workspace",
    created.status === 201,
    String(created.status),
  );
  const pid = created.json.id;
  const base = `/v1/workspaces/${ws}/projects/${pid}`;
  for (const role of ["editor", "viewer"]) {
    const r = await o.call("POST", base + "/members", {
      email: people[role].email,
      role,
    });
    check(
      `owner shares the project as ${role}`,
      r.status === 201,
      String(r.status),
    );
  }
  const doc0 = distributedSchema.parse(scenario(12));
  const layout0 = doc0.nodes.map((n, i) => ({ id: n.id, x: i * 276, y: 0 }));
  const v0 = await o.call("POST", base + "/versions", {
    document: doc0,
    editor: { layout: layout0 },
    message: "initial",
  });
  check(
    "initial version saved (seeds the collaborative document)",
    v0.status === 201,
    String(v0.status),
  );

  // Collaborative editing: two clients edit different fields concurrently, through the real web origin.
  const co = connect(o, base);
  const ce = connect(people.editor.session, base);
  co.connect();
  ce.connect();
  await co.whenSynced(20000);
  await ce.whenSynced(20000);
  const nodes = fromYjs(co.doc).model.nodes;
  const slotNode = nodes.find((n) => typeof n.slots === "number");
  const capNode = nodes.find((n) => typeof n.capacity === "number");
  if (!slotNode || !capNode)
    fatal("the example graph has no node with slots and capacity");
  const slots = slotNode.slots + 17;
  const capacity = capNode.capacity + 23;
  setNodeField(co.doc, slotNode.id, "slots", slots);
  setNodeField(ce.doc, capNode.id, "capacity", capacity);
  const moved = fromYjs(ce.doc);
  moved.layout.find((p) => p.id === nodes[0].id).x = 1500;
  moved.layout.find((p) => p.id === nodes[0].id).y = 321;
  applyToYjs(ce.doc, moved);
  const sees = (c) => {
    const m = fromYjs(c.doc);
    return (
      m.model.nodes.find((n) => n.id === slotNode.id).slots === slots &&
      m.model.nodes.find((n) => n.id === capNode.id).capacity === capacity &&
      m.layout.find((p) => p.id === nodes[0].id).x === 1500
    );
  };
  await until(() => sees(co) && sees(ce), "both clients see both edits");
  check(
    "two users edit the shared architecture concurrently and converge",
    true,
  );
  const expected = fromYjs(co.doc);
  check(
    "both replicas hold identical documents",
    canon(expected) === canon(fromYjs(ce.doc)),
  );

  // Immutable version created from the collaborative document, then an experiment archive from a real engine run.
  const model = parseGraph(expected.model);
  const ver = await o.call("POST", base + "/versions", {
    document: expected.model,
    editor: { layout: expected.layout },
    message: "persistence check",
  });
  check(
    "immutable version saved from the collaborative document",
    ver.status === 201,
    String(ver.status),
  );
  const result = await replay(model);
  const fp = await fingerprint(result);
  const arc = await o.call("POST", base + "/archives", {
    version_id: ver.json.id,
    title: "persistence experiment",
    kind: "experiment",
    engine: ENGINE,
    seeds: [Number(expected.model.seed)],
    payload: {
      manifest: result.manifest,
      result,
      fingerprint: fp,
      engine: ENGINE,
      producer: "client",
    },
  });
  check(
    "experiment archive created from a real engine run",
    arc.status === 201,
    String(arc.status),
  );
  const denied = await people.viewer.session.call("POST", base + "/versions", {
    document: expected.model,
    editor: {},
    message: "x",
  });
  check(
    "a viewer's write is refused before the restart",
    denied.status === 403,
    String(denied.status),
  );
  await co.disconnect();
  await ce.disconnect();

  const state = {
    run,
    base: BASE,
    password,
    workspace: ws,
    project: pid,
    people: Object.fromEntries(
      Object.entries(people).map(([k, v]) => [
        k,
        { email: v.email, id: v.id, cookie: v.session.cookie },
      ]),
    ),
    expected,
    version: {
      id: ver.json.id,
      number: ver.json.number,
      content_hash: ver.json.content_hash,
    },
    archive: {
      id: arc.json.id,
      fingerprint: fp,
      content_hash: arc.json.content_hash,
    },
    volumeCreatedAt: volumeCreated(),
    seededAt: new Date().toISOString(),
  };
  writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
  console.log(
    `state written to ${STATE} (throwaway test users; the file is git-ignored)`,
  );
  return state;
}

async function verify() {
  if (!existsSync(STATE)) fatal(`no ${STATE}; run "seed" first`);
  const st = JSON.parse(readFileSync(STATE, "utf8"));
  await ready();
  const base = `/v1/workspaces/${st.workspace}/projects/${st.project}`;
  const login = {};
  for (const role of ["owner", "editor", "viewer"]) {
    const p = st.people[role];
    const old = new Session(p.cookie);
    const me = await old.call("GET", "/v1/auth/me");
    check(
      `${role}: the pre-restart session cookie is still valid`,
      me.status === 200 && me.json.email === p.email,
      String(me.status),
    );
    const s = new Session();
    const r = await s.call("POST", "/v1/auth/login", {
      email: p.email,
      password: st.password,
    });
    check(
      `${role}: a fresh login with the original password works`,
      r.status === 200,
      String(r.status),
    );
    login[role] = s;
  }
  const o = login.owner;
  const projects = await o.call(
    "GET",
    `/v1/workspaces/${st.workspace}/projects`,
  );
  check(
    "the workspace and project are listed",
    projects.status === 200 && projects.json.some((p) => p.id === st.project),
  );
  const members = await o.call("GET", base + "/members");
  const role = (e) => members.json?.find((m) => m.email === e)?.role;
  check(
    "members and roles are unchanged",
    role(st.people.owner.email) === "owner" &&
      role(st.people.editor.email) === "editor" &&
      role(st.people.viewer.email) === "viewer",
    JSON.stringify(members.json?.map((m) => m.role)),
  );
  const wr = await login.viewer.call("POST", base + "/versions", {
    document: st.expected.model,
    editor: {},
    message: "x",
  });
  check(
    "permissions still enforced: a viewer's write is refused",
    wr.status === 403,
    String(wr.status),
  );
  check(
    "permissions still enforced: a viewer can read",
    (await login.viewer.call("GET", base)).status === 200,
  );

  const versions = await o.call("GET", base + "/versions");
  const v = versions.json?.find((x) => x.id === st.version.id);
  check(
    "the saved version exists with the same number and content hash",
    v &&
      v.number === st.version.number &&
      v.content_hash === st.version.content_hash,
  );
  const full = await o.call("GET", `${base}/versions/${st.version.id}`);
  check(
    "the version's document is byte-identical in canonical form",
    canon(full.json?.document) === canon(st.expected.model),
  );
  const archives = await o.call("GET", base + "/archives");
  const a = archives.json?.find((x) => x.id === st.archive.id);
  check(
    "the experiment archive exists with the same content hash",
    a && a.content_hash === st.archive.content_hash,
  );
  const body = await o.call("GET", `${base}/archives/${st.archive.id}`);
  const payload = body.json?.payload;
  check(
    "the archived result still matches its stored fingerprint",
    payload && (await fingerprint(payload.result)) === st.archive.fingerprint,
  );
  const again = payload && (await fingerprint(await replay(payload.manifest)));
  check(
    "re-executing the archived manifest reproduces the fingerprint",
    again === st.archive.fingerprint,
  );

  for (const who of ["viewer", "editor", "owner"]) {
    const c = connect(login[who], base);
    c.connect();
    try {
      await c.whenSynced(20000);
      const got = fromYjs(c.doc);
      check(
        `${who}: the collaborative document is restored exactly (model and layout)`,
        canon(got) === canon(st.expected),
      );
    } catch (e) {
      check(`${who}: the collaborative document is restored`, false, String(e));
    } finally {
      await c.disconnect();
    }
  }
  const vol = volumeCreated();
  if (st.volumeCreatedAt === null || vol === null)
    console.log(
      "SKIP the database volume identity check (docker volume archflow_pgdata not inspectable here)",
    );
  else
    check(
      "the database volume is the same one (not recreated)",
      vol === st.volumeCreatedAt,
      `${st.volumeCreatedAt} -> ${vol}`,
    );
}

if (mode === "seed") await seed();
else if (mode === "verify") await verify();
else if (mode === "all") {
  await seed();
  dc("stop"); // graceful: containers get SIGTERM and flush; volumes are untouched
  dc("up", "-d", "--wait", "--wait-timeout", "240"); // no --build, no -v, no env overrides
  await verify();
} else fatal("usage: compose-persistence.mjs all|seed|verify [--base URL]");

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length)
  console.log("FAILED:\n  " + failed.map((f) => f.name).join("\n  "));
process.exit(failed.length ? 1 : 0);
