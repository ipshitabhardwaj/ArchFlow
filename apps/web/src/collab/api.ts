/** Typed client for the ArchFlow backend (`/api` is proxied to FastAPI). Authorization is always the server's decision. */
export type User = { id: string; email: string; display_name: string };
export type Role = "owner" | "editor" | "viewer";
export type Workspace = { id: string; name: string; created_at: string };
export type ProjectRow = {
  id: string;
  name: string;
  role: Role;
  head_version_id: string | null;
  created_at?: string;
};
export type Member = {
  user_id: string;
  email: string;
  display_name: string;
  role: Role;
};
export type VersionRow = {
  id: string;
  number: number;
  kind: string;
  message: string;
  content_hash: string;
  created_by: string;
  created_at: string;
  is_head: boolean;
};
export type ArchiveRow = {
  id: string;
  title: string;
  kind: string;
  engine: string;
  seeds: number[];
  version_id: string;
  version_number: number;
  version_hash: string;
  revision_status: "current" | "superseded";
  payload_bytes: number;
  content_hash: string;
  created_by: string;
  created_at: string;
  trust?: string;
  manifest_bound?: boolean;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const base = "/api";
let onUnauthorized: (() => void) | null = null;
export const whenSessionLost = (f: () => void) => {
  onUnauthorized = f;
};

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  quiet = false,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      credentials: "include",
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(method === "GET" ? {} : { "x-requested-with": "archflow" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, "Backend unreachable");
  }
  if (res.status === 204) return undefined as T;
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    if (res.status === 401 && !quiet) onUnauthorized?.();
    const d = (json as { detail?: unknown } | null)?.detail;
    throw new ApiError(
      res.status,
      typeof d === "string" ? d : `Request failed (${res.status})`,
    );
  }
  return json as T;
}

const P = (w: string, p: string) => `/v1/workspaces/${w}/projects/${p}`;
export const api = {
  me: () => call<User>("GET", "/v1/auth/me", undefined, true),
  register: (email: string, password: string, display_name: string) =>
    call<User>("POST", "/v1/auth/register", { email, password, display_name }),
  login: (email: string, password: string) =>
    call<User>("POST", "/v1/auth/login", { email, password }, true),
  logout: () => call<void>("POST", "/v1/auth/logout"),
  workspaces: () => call<Workspace[]>("GET", "/v1/workspaces"),
  createWorkspace: (name: string) =>
    call<Workspace>("POST", "/v1/workspaces", { name }),
  projects: (w: string) =>
    call<ProjectRow[]>("GET", `/v1/workspaces/${w}/projects`),
  createProject: (w: string, name: string) =>
    call<ProjectRow>("POST", `/v1/workspaces/${w}/projects`, { name }),
  project: (w: string, p: string) =>
    call<ProjectRow & { workspace_id: string }>("GET", P(w, p)),
  rename: (w: string, p: string, name: string) =>
    call<{ id: string; name: string }>("PATCH", P(w, p), { name }),
  members: (w: string, p: string) =>
    call<Member[]>("GET", P(w, p) + "/members"),
  addMember: (w: string, p: string, email: string, role: Role) =>
    call<Member>("POST", P(w, p) + "/members", { email, role }),
  setRole: (w: string, p: string, u: string, role: Role) =>
    call<unknown>("PATCH", P(w, p) + `/members/${u}`, { role }),
  removeMember: (w: string, p: string, u: string) =>
    call<void>("DELETE", P(w, p) + `/members/${u}`),
  versions: (w: string, p: string) =>
    call<VersionRow[]>("GET", P(w, p) + "/versions"),
  version: (w: string, p: string, v: string) =>
    call<
      VersionRow & {
        document: Record<string, unknown>;
        editor: Record<string, unknown>;
      }
    >("GET", P(w, p) + `/versions/${v}`),
  saveVersion: (
    w: string,
    p: string,
    document: unknown,
    editor: unknown,
    message: string,
  ) =>
    call<VersionRow>("POST", P(w, p) + "/versions", {
      document,
      editor,
      message,
    }),
  archives: (w: string, p: string) =>
    call<ArchiveRow[]>("GET", P(w, p) + "/archives"),
  archive: (w: string, p: string, a: string) =>
    call<ArchiveRow & { payload: Record<string, unknown> }>(
      "GET",
      P(w, p) + `/archives/${a}`,
    ),
  saveArchive: (
    w: string,
    p: string,
    body: {
      version_id: string;
      title: string;
      kind: string;
      engine: string;
      seeds: number[];
      payload: unknown;
    },
  ) => call<ArchiveRow>("POST", P(w, p) + "/archives", body),
  ticket: (w: string, p: string) =>
    call<{ ticket: string; expires_in: number; role: Role }>(
      "POST",
      P(w, p) + "/collab-ticket",
      {},
    ),
};
