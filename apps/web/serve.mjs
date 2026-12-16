import { createServer, preview } from "vite";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
export async function serve(prod = false) {
  const opts = {
    host: "127.0.0.1",
    port: prod ? 4182 : 5192,
    strictPort: true,
  };
  const server = prod
    ? await preview({ root, preview: opts })
    : await createServer({ root, server: opts });
  if (!prod) await server.listen();
  return { url: "http://127.0.0.1:" + opts.port, close: () => server.close() };
}
