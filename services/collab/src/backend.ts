export type Session = {
  user_id: string;
  display_name: string;
  session_id: string;
  project_id: string;
  workspace_id: string;
  role: "viewer" | "editor" | "owner";
  session_expires_at: string;
};
export type HeadVersion = {
  version_id: string;
  kind: string;
  document: Record<string, never>;
  editor: Record<string, never>;
  name: string;
} | null;
export type Loaded = {
  snapshot: string | null;
  through_seq: number;
  updates: { seq: number; data: string }[];
};

export class BackendError extends Error {
  constructor(
    readonly status: number,
    what: string,
  ) {
    super(`${what}: HTTP ${status}`);
  }
}

/** The collaboration service's only path to data. It holds a service secret, never a database URL. */
export class Backend {
  constructor(
    private readonly base: string,
    private readonly secret: string,
    private readonly timeoutMs = 5000,
  ) {}

  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const res = await fetch(this.base + path, {
      method,
      headers: {
        "x-internal-secret": this.secret,
        "content-type": "application/json",
      },
      body: body === undefined ? null : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok)
      throw new BackendError(res.status, `${method} ${path.split("?")[0]}`);
    return (await res.json()) as T;
  }

  redeem(ticket: string) {
    return this.call<Session>("POST", "/internal/v1/collab/redeem", { ticket });
  }
  check(s: { session_id: string; project_id: string; user_id: string }) {
    return this.call<{ active: boolean; role: Session["role"] | null }>(
      "POST",
      "/internal/v1/collab/check",
      s,
    );
  }
  load(project: string) {
    return this.call<Loaded>("GET", `/internal/v1/projects/${project}/ydoc`);
  }
  append(project: string, data: Uint8Array) {
    return this.call<{ seq: number }>(
      "POST",
      `/internal/v1/projects/${project}/ydoc/updates`,
      { data: Buffer.from(data).toString("base64") },
    );
  }
  compact(project: string, data: Uint8Array, through: number) {
    return this.call<{ through_seq: number }>(
      "POST",
      `/internal/v1/projects/${project}/ydoc/compact`,
      { data: Buffer.from(data).toString("base64"), through_seq: through },
    );
  }
  head(project: string) {
    return this.call<HeadVersion>(
      "GET",
      `/internal/v1/projects/${project}/head`,
    );
  }
  audit(
    action: string,
    outcome: string,
    user: string,
    project: string,
    subject = "",
  ) {
    return this.call("POST", "/internal/v1/audit", {
      action,
      outcome,
      user_id: user,
      project_id: project,
      subject,
    }).catch(() => undefined);
  }
  async ready() {
    const r = await fetch(this.base + "/readyz", {
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return r.ok;
  }
}
