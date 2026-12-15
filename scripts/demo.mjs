import { Simulation, canonical } from "@archflow/simulation-engine";
import { load, digest, identity, verify } from "./headless.mjs";
import assert from "node:assert/strict";

const check = process.argv.includes("--check");
for (const name of check
  ? ["manifest", "overload"]
  : [process.argv[2] ?? "manifest"]) {
  assert.ok(["manifest", "overload"].includes(name));
  const m = load(name);
  const sim = new Simulation(m, 3);
  const result = sim.run();
  verify(result);
  const replay = new Simulation(m);
  while (!replay.inspect().reason) replay.batch(137);
  assert.equal(canonical(result), canonical(replay.result()));
  if (name === "overload")
    assert.ok(
      result.components.some((c) => c.rejections > 0 && c.maxDepth > 0),
    );
  const fingerprint = digest(result);
  console.log(
    check
      ? name + " " + fingerprint
      : JSON.stringify(
          {
            identity,
            fingerprint,
            conserved: true,
            replayed: true,
            result,
            traces: sim.traces(),
          },
          null,
          2,
        ),
  );
}
