import { Simulation } from "@archflow/simulation-engine";
import { readFileSync, writeFileSync } from "node:fs";
import { identity, digest, verify, load } from "./headless.mjs";
import assert from "node:assert/strict";
const read = (path) =>
  JSON.parse(readFileSync("docs/" + path + ".json", "utf8"));
const records = [];
function compare(name, manifest, prior) {
  const r = new Simulation(manifest).run();
  verify(r);
  const normalized = digest({ ...r, engineVersion: "0.1.0" });
  assert.equal(normalized, prior);
  records.push({ name, prior, normalized, current: digest(r) });
}
for (const { manifest, runs } of read("simulation/replicates").cases) {
  for (const { seed, fingerprint } of runs)
    compare(
      "c" +
        manifest.architecture.nodes[1].workers +
        "-rate" +
        manifest.workload.ratePerSecond +
        "-seed" +
        seed,
      { ...manifest, seed },
      fingerprint,
    );
}
for (const { name, manifest, median } of read("benchmarks/results").workloads)
  compare(name, manifest, median.fingerprint);
compare(
  "overload",
  load("overload"),
  "c49e20ffebb1c18c19bfc130c9336ad116ab3e83b82defb3667a33e79e9ec578",
);
if (!process.argv.includes("--check"))
  writeFileSync(
    "docs/audits/data/replay.json",
    JSON.stringify({ identity, records }, null, 2),
  );
console.log(records.length, "normalized matches");
