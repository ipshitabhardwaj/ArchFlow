import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { requireCompletedRun } from "./mutant-diagnostics.mjs";
const data = [];
for (const [anchor, replacement] of [
  ["s.tokens < n.cost", "s.tokens <= n.cost"],
  ["t > this.now) break", "t >= this.now) break"],
  ["retry < policy.retries", "retry <= policy.retries"],
  [
    '!left || (n.join === "first" && x === "success"',
    '!left || (n.join === "all" && x === "success"',
  ],
  [
    "worker.gauge.fifo.size >= n.capacity",
    "worker.gauge.fifo.size > n.capacity",
  ],
  ["if (waiting && n.coalesce)", "if (false && waiting && n.coalesce)"],
]) {
  const child = spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--config",
      "scripts/mutation.config.mjs",
      "--bail=1",
      "--reporter=json",
      "tests/distributed-safety.test.ts",
    ],
    {
      encoding: "utf8",
      timeout: 120000,
      env: {
        ...process.env,
        ARCHFLOW_MUTANT: JSON.stringify(["distributed", anchor, replacement]),
      },
    },
  );
  const output = requireCompletedRun(child, anchor);
  const failures = output.testResults.flatMap((t) =>
    t.assertionResults.filter((a) => a.status === "failed").map((a) => a.title),
  );
  console.log(anchor, child.status, failures);
  assert.equal(child.status, 1);
  assert.ok(failures.length);
  data.push({ anchor, replacement, failures });
}
mkdirSync("docs/distributed", { recursive: true });
writeFileSync("docs/distributed/mutations.json", JSON.stringify(data, null, 2));
