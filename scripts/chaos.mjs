import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const bundle = await build({
  stdin: {
    contents: ["suites", "execute", "model", "analysis", "stats"]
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
  suites,
  resilienceSuite,
  execute,
  trial,
  verdict,
  summary,
  keys,
  compare,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const output = [];
for (const [i, name] of suites.entries()) {
  const trials = resilienceSuite(i).map(trial);
  for (const t of trials) {
    for (const seed of t.spec.seeds) {
      const rep = await execute(t.spec, seed, false);
      assert.equal(rep.status, "completed");
      t.reps.push(rep);
    }
    t.status = "completed";
  }
  const variants = trials.map((t) => ({
    spec: t.spec,
    reps: t.reps,
    slo: verdict(t),
    stats: Object.fromEntries(
      keys.map((k) => [k, { ...summary(t, k), ...compare(trials[0], t, k) }]),
    ),
  }));
  output.push({ name, variants });
  console.log(
    name,
    variants.map((v) => [
      v.slo,
      v.stats.throughput.mean,
      v.stats.recovery.mean,
    ]),
  );
}
writeFileSync(
  "docs/chaos/evidence/suites.json",
  JSON.stringify(output, null, 2),
);
