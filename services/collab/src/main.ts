import { Backend } from "./backend.js";
import { CollabServer } from "./server.js";

const secret = process.env["ARCHFLOW_INTERNAL_SECRET"];
if (!secret || secret.length < 24) {
  console.error("ARCHFLOW_INTERNAL_SECRET must be set to at least 24 characters");
  process.exit(1);
}
const server = new CollabServer({
  backend: new Backend(process.env["ARCHFLOW_API_URL"] ?? "http://127.0.0.1:8000", secret),
  host: process.env["COLLAB_HOST"] ?? "127.0.0.1",
  port: Number(process.env["COLLAB_PORT"] ?? 1235),
  allowedOrigins: (process.env["ARCHFLOW_CORS_ORIGINS"] ?? "http://127.0.0.1:5173").split(",").filter(Boolean),
  log: (event, data) => console.log(JSON.stringify({ t: new Date().toISOString(), event, ...data })),
});
const port = await server.listen();
console.log(JSON.stringify({ event: "listening", port }));
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => void server.close().then(() => process.exit(0)));
