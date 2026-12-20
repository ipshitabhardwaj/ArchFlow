// Starts the Compose stack and waits for every health check. Only an actual execution of this script may be reported as
// "Compose verified". Requires Docker; see docs/collab/docker.md. Tears the stack down (volumes kept) when finished.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
const env = {
  ...process.env,
  POSTGRES_PASSWORD: randomBytes(18).toString("base64url"),
  ARCHFLOW_INTERNAL_SECRET: randomBytes(32).toString("base64url"),
};
const dc = (...a) =>
  spawnSync("docker", ["compose", ...a], {
    env,
    encoding: "utf8",
    stdio: ["ignore", "inherit", "inherit"],
  });
let code = dc("up", "-d", "--build", "--wait", "--wait-timeout", "240").status;
if (code === 0) {
  const internal = await fetch(
    "http://127.0.0.1:8080/api/internal/v1/projects/x/ydoc",
  ).catch(() => null);
  console.log("internal API through the public origin:", internal?.status);
  if (internal?.status !== 404) code = 1;
  for (const [name, url] of [
    ["web", "http://127.0.0.1:8080/api/readyz"],
    ["collab", "http://127.0.0.1:8080/collab/healthz"],
  ]) {
    const r = await fetch(url).catch(() => null);
    console.log(name, r?.status);
    if (!r?.ok) code = 1;
  }
}
dc("down");
process.exit(code ? 1 : 0);
