// One entry point for every verification stage, with recorded exit codes and explicit BLOCKED states.
//
//   node scripts/verify.mjs --list
//   node scripts/verify.mjs                       # everything that can run here
//   node scripts/verify.mjs --only unit,backend   # selected stages (use this under a per-command time cap)
//   node scripts/verify.mjs --group fast|slow|services|browser|docker
//
// Exit codes: 0 every selected stage passed; 1 a stage FAILED; 3 nothing failed but at least one stage was BLOCKED
// (its prerequisite is missing). A blocked stage is never reported as passed. Results: docs/verification/last-run.json
import { spawnSync } from "node:child_process";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const win = process.platform === "win32";
const python = process.env.ARCHFLOW_PYTHON ?? (win ? "python" : "python3");
const pnpm = win ? "pnpm.cmd" : "pnpm";
const npx = win ? "npx.cmd" : "npx";
const sh = (cmd, args, opt = {}) =>
  spawnSync(cmd, args, {
    encoding: "utf8",
    shell: win && cmd.endsWith(".cmd"),
    ...opt,
  });
const ok = (cmd, args) => sh(cmd, args, { timeout: 30000 }).status === 0;

const needsPython = () =>
  ok(python, [
    "-c",
    "import fastapi, sqlalchemy, alembic, psycopg, argon2, pgserver, pytest, uvicorn",
  ])
    ? null
    : `Python with backend/requirements-dev.txt is not available (ARCHFLOW_PYTHON=${python})`;
const needsChrome = () => {
  const r = sh(
    process.execPath,
    [
      "-e",
      "import('playwright-core').then(async m=>{const b=await m.chromium.launch({channel:'chrome'});await b.close()}).catch(()=>process.exit(1))",
    ],
    { timeout: 60000 },
  );
  return r.status === 0
    ? null
    : "Google Chrome could not be launched through playwright-core (channel chrome)";
};
const needsDocker = () =>
  ok("docker", ["compose", "version"])
    ? null
    : "docker compose is not available";

const stages = [
  { id: "build", group: "fast", cmd: [pnpm, ["build"]] },
  { id: "typecheck", group: "fast", cmd: [pnpm, ["typecheck"]] },
  {
    id: "schemas",
    group: "fast",
    cmd: [process.execPath, ["scripts/schemas.mjs", "--check"]],
  },
  { id: "unit", group: "fast", cmd: [pnpm, ["test"]] },
  {
    id: "demo",
    group: "fast",
    cmd: [process.execPath, ["scripts/demo.mjs", "--check"]],
  },
  {
    id: "analytical",
    group: "fast",
    cmd: [process.execPath, ["scripts/analytical.mjs", "--check"]],
  },
  {
    id: "tandem",
    group: "fast",
    cmd: [process.execPath, ["scripts/tandem.mjs", "--check"]],
  },
  {
    id: "replay-audit",
    group: "fast",
    cmd: [process.execPath, ["scripts/replay-audit.mjs", "--check"]],
  },
  { id: "format", group: "fast", cmd: [npx, ["prettier", "--check", "."]] },
  {
    id: "mutations",
    group: "slow",
    cmd: [process.execPath, ["scripts/mutations.mjs"]],
  },
  {
    id: "chaos-mutations",
    group: "slow",
    cmd: [process.execPath, ["scripts/chaos-mutations.mjs"]],
  },
  {
    id: "distributed-mutations",
    group: "slow",
    cmd: [process.execPath, ["scripts/distributed-mutations.mjs"]],
  },
  {
    id: "backend",
    group: "services",
    needs: needsPython,
    cmd: [python, ["-m", "pytest", "-q"], { cwd: "backend" }],
  },
  {
    id: "integration",
    group: "services",
    needs: needsPython,
    cmd: [npx, ["vitest", "run", "--config", "vitest.integration.config.ts"]],
  },
  {
    id: "browser",
    group: "browser",
    needs: () => needsPython() ?? needsChrome(),
    cmd: [process.execPath, ["scripts/collab-browser.mjs"]],
  },
  {
    id: "compose-config",
    group: "docker",
    needs: needsDocker,
    cmd: ["docker", ["compose", "--env-file", ".env.example", "config", "-q"]],
    env: { POSTGRES_PASSWORD: "x", ARCHFLOW_INTERNAL_SECRET: "x" },
  },
  {
    id: "compose-up",
    group: "docker",
    needs: needsDocker,
    cmd: [process.execPath, ["scripts/compose-smoke.mjs"]],
  },
];

const args = process.argv.slice(2);
const val = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
if (args.includes("--list")) {
  for (const s of stages) console.log(s.group.padEnd(9), s.id);
  process.exit(0);
}
const only = val("--only")?.split(",");
const group = val("--group");
const picked = stages.filter((s) =>
  only ? only.includes(s.id) : group ? s.group === group : true,
);
if (!picked.length) {
  console.error("No stage matches");
  process.exit(2);
}

const file = "docs/verification/last-run.json";
mkdirSync("docs/verification", { recursive: true });
const record = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : { stages: {} };
record.environment = {
  node: process.version,
  platform: process.platform,
  python,
};

for (const s of picked) {
  const missing = s.needs?.() ?? null;
  const entry = { at: new Date().toISOString() };
  if (missing) {
    Object.assign(entry, { status: "BLOCKED", reason: missing });
    console.log(`BLOCKED ${s.id}: ${missing}`);
  } else {
    const t = Date.now();
    const [cmd, a, o = {}] = s.cmd;
    const r = sh(cmd, a, {
      ...o,
      env: { ...process.env, ...(s.env ?? {}) },
      maxBuffer: 1 << 28,
    });
    const text = (r.stdout ?? "") + (r.stderr ?? "");
    Object.assign(entry, {
      status: r.status === 0 ? "PASS" : "FAIL",
      exitCode: r.status,
      ms: Date.now() - t,
      tail: text.split("\n").slice(-12).join("\n").slice(-1500),
    });
    console.log(
      `${entry.status.padEnd(7)} ${s.id} (exit ${r.status}, ${((Date.now() - t) / 1000).toFixed(1)} s)`,
    );
    if (entry.status === "FAIL") console.log(entry.tail);
  }
  record.stages[s.id] = entry;
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
}
const run = picked.map((s) => record.stages[s.id].status);
const failed = run.includes("FAIL"),
  blocked = run.includes("BLOCKED");
console.log(
  failed
    ? "RESULT: FAILED"
    : blocked
      ? "RESULT: passed stages are green; BLOCKED stages are NOT verified"
      : "RESULT: all selected stages passed",
);
process.exit(failed ? 1 : blocked ? 3 : 0);
