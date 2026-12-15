import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { parseManifest } from "@archflow/contracts";
import { canonical, engineVersion } from "@archflow/simulation-engine";

export const load = (name) =>
  parseManifest(readFileSync("examples/" + name + ".json", "utf8"));
export const digest = (result) =>
  createHash("sha256").update(canonical(result)).digest("hex");
const hash = createHash("sha256");
for (const pkg of ["contracts", "simulation-engine"]) {
  const dir = "packages/" + pkg + "/dist/";
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".js"))
    .sort())
    hash.update(pkg + "/" + name + "\0").update(readFileSync(dir + name));
}
hash.update(readFileSync("pnpm-lock.yaml"));
export const identity = {
  engineVersion,
  buildId: hash.digest("hex"),
  runtime: process.version,
  platform: process.platform + "-" + process.arch,
};

export function verify(result) {
  const { global: g, observation: w, components, transit } = result;
  assert.equal(result.reason, "horizon", JSON.stringify(result.error));
  assert.equal(
    g.generated,
    g.completed + g.failed + g.dropped + g.cancelled + g.inFlight,
  );
  assert.equal(
    w.initialInFlight + w.generated,
    w.completed + w.failed + w.dropped + w.cancelled + w.finalInFlight,
  );
  assert.equal(
    g.inFlight,
    components.reduce((n, c) => n + c.active + c.depth, transit),
  );
}
