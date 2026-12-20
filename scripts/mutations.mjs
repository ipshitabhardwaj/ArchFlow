import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const mutants = [
  ["scheduler", "a.sequence < b.sequence", "a.sequence > b.sequence"],
  [
    "index",
    "s.depth >= s.node.queueCapacity",
    "s.depth > s.node.queueCapacity",
  ],
  ["index", 'this.count("dropped", measured)', "void 0"],
  ["metrics", "ratio(this.sum, this.size)", "ratio(this.sum, this.size+1)"],
  ["metrics", "Math.ceil", "Math.floor"],
  ["index", "s.active--", "s.active+=0"],
  ["index", "t >= this.m.workload.warmupMs", "t > this.m.workload.warmupMs"],
  ["random", "m.seed,", "0,"],
  ["index", "this.processed >= this.m.limits.maxEvents", "false"],
  ["metrics", "ratio(v.queued, v.admissions)", "ratio(v.queued, v.arrivals)"],
];
const data = [];
const original = [
  "runtime",
  "scheduler",
  "stations",
  "properties",
  "boundary",
].map((n) => "tests/" + n + ".test.ts");
function trial(m, files) {
  const child = spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--config",
      "scripts/mutation.config.mjs",
      // No --bail: with several test files running in parallel, bailing on the first failure raced the JSON
      // reporter. In about 2 of 10 runs of the `s.active--` mutant vitest exited 1 (the mutant was killed) but the
      // report held no results (success:true, 0 failed), so the harness assertion below failed on a detected
      // mutant. Running every file to completion gives a complete, deterministic report (15 of 15 runs).
      "--reporter=json",
      ...files,
    ],
    {
      encoding: "utf8",
      timeout: 90000,
      env: { ...process.env, ARCHFLOW_MUTANT: JSON.stringify(m) },
    },
  );
  if (!child.stderr?.includes("mutation-applied") || child.error)
    throw Error(child.stderr + child.error);
  const result = JSON.parse(child.stdout);
  const failures = result.testResults.flatMap((t) =>
    t.assertionResults.filter((a) => a.status === "failed").map((a) => a.title),
  );
  assert.ok(
    (child.status === 0 && result.numPassedTests > 0) ||
      (child.status === 1 && failures.length > 0),
  );
  return {
    status: child.status,
    failed: failures,
    passed: result.numPassedTests,
  };
}
for (const m of mutants) {
  const baseline = trial(m, original);
  const extra =
    baseline.status === 0
      ? trial(m, ["tests/differential.test.ts", "tests/adversarial.test.ts"])
      : null;
  data.push({ m, baseline, extra });
  console.log(m[1], baseline.status, extra?.status);
}
writeFileSync("docs/audits/data/mutations.json", JSON.stringify(data, null, 2));
assert.ok(data.every((r) => r.baseline.status === 1 || r.extra?.status === 1));
