import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const bundle = await build({
  stdin: {
    contents: ["demos", "execute", "model", "analysis", "stats", "diagnose"]
      .map((n) => 'export * from "./apps/web/src/lab/' + n + '.ts"')
      .join("\n"),
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  write: false,
  format: "esm",
});
const {
  demo,
  demos,
  execute,
  trial,
  verdict,
  summary,
  keys,
  diagnose,
  pareto,
  capacity,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const evidence = [];
for (const [i, [name]] of demos.entries()) {
  const list = demo(i).map(trial);
  for (const t of list) {
    for (const seed of t.spec.seeds) {
      const r = await execute(t.spec, seed, false);
      assert.equal(r.status, "completed");
      t.reps.push(r);
    }
    t.status = "completed";
  }
  const start = performance.now();
  const runs = list.map((t) => ({
    id: t.id,
    spec: t.spec,
    replications: t.reps.map(({ identity, seed, metrics, events }) => ({
      identity,
      seed,
      metrics,
      events,
    })),
    objective: verdict(t),
    findings: diagnose(t.spec, t.reps[0]),
    stats: Object.fromEntries(keys.map((k) => [k, summary(t, k)])),
  }));
  const bounds = capacity(list),
    front = pareto(list, "cost", "throughput");
  evidence.push({
    name,
    runs,
    bounds,
    front,
    aggregationMs: performance.now() - start,
  });
  console.log(
    name,
    runs.length,
    runs.map((r) => r.objective),
  );
}
writeFileSync(
  "docs/experiments/evidence/demos.json",
  JSON.stringify(evidence, null, 2),
);
