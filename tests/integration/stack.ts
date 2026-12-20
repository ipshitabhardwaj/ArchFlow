import { CollabClient } from "@archflow/collab";
import { Backend } from "../../services/collab/src/backend.js";
import { CollabServer, type Config } from "../../services/collab/src/server.js";

export type Stack = { api: string; secret: string; db: string };
export type User = {
  stack: Stack;
  email: string;
  token: string;
  id: string;
  workspace: string;
  name: string;
};
export type Project = { id: string; workspace: string; base: string };

export async function startCollab(
  stack: Stack,
  overrides: Partial<Config> = {},
) {
  const server = new CollabServer({
    backend: new Backend(stack.api, stack.secret),
    flushMs: 40,
    recheckMs: 150,
    allowedOrigins: [],
    ...overrides,
  });
  const port = await server.listen();
  return { server, port, url: `ws://127.0.0.1:${port}/ws` };
}

export async function call(
  stack: Stack,
  method: string,
  path: string,
  token?: string | null,
  body?: unknown,
) {
  const res = await fetch(stack.api + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, headers: res.headers };
}

let counter = 0;
export async function newUser(stack: Stack, label = "u"): Promise<User> {
  const email = `${label}-${Date.now()}-${counter++}@example.com`;
  const password = "integration test passphrase";
  let r = await call(stack, "POST", "/v1/auth/register", null, {
    email,
    password,
    display_name: label,
  });
  if (r.status !== 201)
    throw new Error("register " + r.status + JSON.stringify(r.json));
  r = await fetch(stack.api + "/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-return-token": "1" },
    body: JSON.stringify({ email, password }),
  });
  const token = r.headers.get("x-session-token")!;
  const me = (await r.json()) as { id: string };
  const workspaces = (await call(stack, "GET", "/v1/workspaces", token))
    .json as { id: string }[];
  void workspaces;
  return {
    stack,
    email,
    token,
    id: me.id,
    workspace: workspaces[0]!.id,
    name: label,
  };
}

export async function newProject(owner: User, name = "Shop"): Promise<Project> {
  const r = await call(
    owner.stack,
    "POST",
    `/v1/workspaces/${owner.workspace}/projects`,
    owner.token,
    { name },
  );
  if (r.status !== 201) throw new Error("project " + r.status);
  return {
    id: r.json.id,
    workspace: owner.workspace,
    base: `/v1/workspaces/${owner.workspace}/projects/${r.json.id}`,
  };
}

export const share = async (
  owner: User,
  project: Project,
  other: User,
  role: string,
) =>
  (
    await call(owner.stack, "POST", `${project.base}/members`, owner.token, {
      email: other.email,
      role,
    })
  ).status;

export const ticket = (user: User, project: Project) =>
  call(user.stack, "POST", `${project.base}/collab-ticket`, user.token);

/** A real replica connected through a real WebSocket. */
export function connect(
  user: User,
  project: Project,
  url: string,
  opts: Partial<ConstructorParameters<typeof CollabClient>[0]> = {},
) {
  const client = new CollabClient({
    url,
    minDelayMs: 30,
    maxDelayMs: 200,
    getTicket: async () => {
      const r = await ticket(user, project);
      if (r.status !== 201)
        throw Object.assign(new Error("ticket " + r.status), {
          status: r.status,
        });
      return r.json.ticket as string;
    },
    ...opts,
  });
  client.connect();
  return client;
}

export const until = async <T>(
  fn: () => T | Promise<T>,
  ms = 5000,
  what = "condition",
): Promise<T> => {
  const t = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t > ms) throw new Error("timed out waiting for " + what);
    await new Promise((r) => setTimeout(r, 15));
  }
};
