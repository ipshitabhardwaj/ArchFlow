/**
 * The browser's network path without a browser: the built web app's proxy, cookie-only authentication with the CSRF
 * header, and a collaboration socket through /collab. Needs `pnpm build` first (apps/web/dist).
 */
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CollabClient, fromYjs } from "@archflow/collab";
import { distributedSchema, scenario } from "@archflow/contracts";
import { startCollab, type Stack } from "./stack.js";

const stack: Stack = inject("stack");
const built = existsSync("apps/web/dist/index.html");
let web: { url: string; close(): unknown };
let collab: Awaited<ReturnType<typeof startCollab>>;

beforeAll(async () => {
  if (!built) return;
  collab = await startCollab(stack);
  process.env["ARCHFLOW_API_URL"] = stack.api;
  process.env["ARCHFLOW_COLLAB_URL"] = `http://127.0.0.1:${collab.port}`;
  const m = (await import(
    pathToFileURL(resolve("apps/web/serve.mjs")).href
  )) as { serve(prod: boolean): Promise<typeof web> };
  web = await m.serve(true);
});
afterAll(async () => {
  if (!built) return;
  await web.close();
  await collab.server.close();
});

const jar = () => {
  let cookie = "";
  return async (path: string, init: RequestInit & { csrf?: boolean } = {}) => {
    const { csrf = true, ...rest } = init;
    const res = await fetch(web.url + "/api" + path, {
      ...rest,
      headers: {
        ...(rest.body ? { "content-type": "application/json" } : {}),
        ...(csrf && rest.method && rest.method !== "GET"
          ? { "x-requested-with": "archflow" }
          : {}),
        ...(cookie ? { cookie } : {}),
      },
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
    const text = await res.text();
    return {
      status: res.status,
      json: text ? JSON.parse(text) : null,
      setCookie: set,
    };
  };
};

describe.skipIf(!built)("through the web origin", () => {
  test("health passes through; the internal API is not reachable even with the correct secret", async () => {
    expect((await fetch(web.url + "/api/healthz")).status).toBe(200);
    const r = await fetch(
      web.url +
        "/api/internal/v1/projects/00000000-0000-0000-0000-000000000000/ydoc",
      {
        headers: { "x-internal-secret": stack.secret },
      },
    );
    expect(r.status).toBe(404);
  });

  test("a browser-style session: HttpOnly cookie, no token in the body, CSRF header required, logout ends it", async () => {
    const c = jar();
    const email = `proxy-${Date.now()}@example.com`;
    const body = JSON.stringify({
      email,
      password: "a long enough passphrase",
      display_name: "Proxy",
    });
    expect(
      (await c("/v1/auth/register", { method: "POST", body })).status,
    ).toBe(201);
    const login = await c("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password: "a long enough passphrase" }),
    });
    expect(login.status).toBe(200);
    expect(login.setCookie).toMatch(/HttpOnly/i);
    expect(login.setCookie).toMatch(/SameSite=lax/i);
    expect(JSON.stringify(login.json)).not.toMatch(/token/i);
    expect((await c("/v1/auth/me")).json.email).toBe(email);
    // cookie-authenticated unsafe request without the CSRF header is refused
    expect(
      (
        await c("/v1/workspaces", {
          method: "POST",
          body: JSON.stringify({ name: "x" }),
          csrf: false,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await c("/v1/workspaces", {
          method: "POST",
          body: JSON.stringify({ name: "x" }),
        })
      ).status,
    ).toBe(201);
    expect((await c("/v1/auth/logout", { method: "POST" })).status).toBe(204);
    expect((await c("/v1/auth/me")).status).toBe(401);
  });

  test("a collaboration socket works through /collab with a cookie-obtained ticket", async () => {
    const c = jar();
    const email = `proxy-ws-${Date.now()}@example.com`;
    const pw = "a long enough passphrase";
    await c("/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password: pw, display_name: "Ws" }),
    });
    await c("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password: pw }),
    });
    const ws = (await c("/v1/workspaces")).json[0].id as string;
    const pid = (
      await c(`/v1/workspaces/${ws}/projects`, {
        method: "POST",
        body: JSON.stringify({ name: "P" }),
      })
    ).json.id as string;
    const base = `/v1/workspaces/${ws}/projects/${pid}`;
    const doc = distributedSchema.parse(scenario(0));
    expect(
      (
        await c(base + "/versions", {
          method: "POST",
          body: JSON.stringify({ document: doc, editor: {} }),
        })
      ).status,
    ).toBe(201);
    const client = new CollabClient({
      url: web.url.replace("http", "ws") + "/collab/ws",
      getTicket: async () =>
        (await c(base + "/collab-ticket", { method: "POST", body: "{}" })).json
          .ticket,
    });
    client.connect();
    try {
      await client.whenSynced(8000);
      expect(fromYjs(client.doc)?.model["nodes"]).toHaveLength(
        doc.nodes.length,
      );
    } finally {
      client.destroy();
    }
  });
});
