import { defineConfig } from "vite";

/**
 * Development and preview proxy. The browser talks to one origin, so the session cookie stays first-party and no
 * CORS exception is needed. Targets are overridable for Docker Compose (docs/collab/setup.md).
 */
const api = process.env["ARCHFLOW_API_URL"] ?? "http://127.0.0.1:8000";
const collab = process.env["ARCHFLOW_COLLAB_URL"] ?? "http://127.0.0.1:1235";
const proxy = {
  "/api": {
    target: api,
    changeOrigin: false,
    rewrite: (p: string) => p.replace(/^\/api/, ""),
    // The internal API (service-to-service, secret protected) is never exposed on the browser-facing origin.
    bypass: (
      req: { url?: string },
      res: { statusCode: number; end: () => void } | undefined,
    ) => {
      if (req.url?.startsWith("/api/internal") && res) {
        res.statusCode = 404;
        res.end();
        return false as const;
      }
      return undefined;
    },
  },
  "/collab": {
    target: collab,
    ws: true,
    changeOrigin: false,
    rewrite: (p: string) => p.replace(/^\/collab/, ""),
  },
};
export default defineConfig({ server: { proxy }, preview: { proxy } });
