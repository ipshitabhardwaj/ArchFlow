import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { requireCompletedRun } from "./mutant-diagnostics.mjs";
import { writeFileSync } from "node:fs";
const results = [];
for (const [from, to, mod = "infrastructure"] of [
  [
    "time === this.infra.next()",
    "time === this.infra.next() && this.heap.peek()?.atMs !== time",
    "distributed",
  ],
  ["if (!this.mayStart()) break;", "if (false) break;"],
  [
    "n >= (failing ? h.failures : h.passes)",
    "n > (failing ? h.failures : h.passes)",
  ],
  [
    "this.complete = t + (d > 0 ? p.startup : p.drain)",
    "this.complete = t + 1",
  ],
  ["this.cooldown = t + p.cooldown", "this.cooldown = t"],
  ["streak >= r.sustain && recovered", "streak >= 1 && recovered"],
  [
    "if (canInterrupt && !s.interrupts.delete(c.op)) return;",
    "if (canInterrupt) s.interrupts.delete(c.op);",
    "distributed",
  ],
  ['this.inc("redelivered");', 'this.inc("redelivered", 2);', "distributed"],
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
      "tests/chaos.test.ts",
    ],
    {
      encoding: "utf8",
      timeout: 90000,
      env: { ...process.env, ARCHFLOW_MUTANT: JSON.stringify([mod, from, to]) },
    },
  );
  const report = requireCompletedRun(child, from);
  const failures = report.testResults.flatMap((t) =>
    t.assertionResults.filter((a) => a.status === "failed").map((a) => a.title),
  );
  console.log(from, failures);
  assert.ok(child.status === 1 && failures.length);
  results.push({ mod, from, to, failures });
}
writeFileSync(
  "docs/chaos/evidence/mutations.json",
  JSON.stringify(results, null, 2),
);
