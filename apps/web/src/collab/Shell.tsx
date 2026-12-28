import { useCallback, useEffect, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import {
  LogOut,
  Share2,
  History,
  Archive,
  Save,
  ArrowLeft,
  Cloud,
} from "lucide-react";
import { scenario, parseGraph, distributedSchema } from "@archflow/contracts";
import type { DistributedResult } from "@archflow/simulation-engine";
import {
  ENGINE,
  canonicalJson,
  fingerprint,
  verifyArchive,
  type Verdict,
} from "@archflow/collab";
import { GraphStudio } from "../GraphStudio";
import {
  api,
  ApiError,
  whenSessionLost,
  type ArchiveRow,
  type Member,
  type ProjectRow,
  type Role,
  type User,
  type VersionRow,
  type Workspace,
} from "./api";
import { useCollab, type CollabState } from "./useCollab";
import { diff, type Change } from "../lab/diff";
import { Brand, NavTabs, ThemeButton } from "../shell";
import { clearAll, clearReplica, replicaKey } from "./local";

const LOCAL_KEY = "archflow.graph.v2";
const msg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));
const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((x) => x[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

function route() {
  const m = /^#\/w\/([\w-]+)\/p\/([\w-]+)/.exec(location.hash);
  return m ? { w: m[1]!, p: m[2]! } : null;
}

export function CollabApp() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [r, setR] = useState(route);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    whenSessionLost(() => {
      setUser(null);
      setExpired(true);
    });
    api
      .me()
      .then(setUser)
      .catch(() => setUser(null));
    const h = () => setR(route());
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, []);
  if (user === undefined)
    return (
      <div className="shell">
        <main className="splash" aria-busy="true">
          <Brand />
          <span className="spin" aria-hidden="true" />
          <p>Restoring session…</p>
        </main>
      </div>
    );
  if (!user)
    return (
      <Auth
        expired={expired}
        onUser={(u) => {
          setExpired(false);
          setUser(u);
        }}
      />
    );
  const logout = async () => {
    await api.logout().catch(() => undefined);
    await clearAll();
    setUser(null);
    location.hash = "";
  };
  return (
    <div className="shell">
      {r ? (
        <Workbench key={r.p} user={user} w={r.w} p={r.p} onLogout={logout} />
      ) : (
        <Home user={user} onLogout={logout} />
      )}
    </div>
  );
}

function Auth({
  onUser,
  expired,
}: {
  onUser: (u: User) => void;
  expired: boolean;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      if (mode === "register") await api.register(email, password, name);
      onUser(await api.login(email, password));
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="shell">
      <header className="top row">
        <Brand />
        <NavTabs current="projects" />
        <span style={{ flex: 1 }} />
        <ThemeButton />
      </header>
      <main className="authpage">
        <section className="authintro" aria-label="About ArchFlow">
          <h1>Design the architecture. Run it before you build it.</h1>
          <ul>
            <li>
              Model services, queues, caches and databases as an executable
              graph.
            </li>
            <li>
              Deterministic simulation: the same manifest and seed give the same
              result.
            </li>
            <li>
              Share a project and edit together; every saved version is kept.
            </li>
            <li>Archive experiments as immutable, verifiable records.</li>
          </ul>
          <small>
            Simulated results depend on your model; no production performance is
            implied.
          </small>
        </section>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
          aria-label="Sign in"
        >
          <h2>{mode === "login" ? "Sign in" : "Create account"}</h2>
          {expired && (
            <p className="err" role="alert">
              Your session expired. Sign in again; unsynced edits are kept on
              this device.
            </p>
          )}
          {mode === "register" && (
            <input
              aria-label="Display name"
              placeholder="Display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
            />
          )}
          <input
            aria-label="Email"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            aria-label="Password"
            type="password"
            placeholder="Password (10+ characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={mode === "register" ? 10 : 1}
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
          />
          {err && (
            <p className="err" role="alert">
              {err}
            </p>
          )}
          <div className="row">
            <button className="primary" disabled={busy}>
              {mode === "login" ? "Sign in" : "Register"}
            </button>
            <button
              type="button"
              onClick={() => setMode(mode === "login" ? "register" : "login")}
            >
              {mode === "login" ? "Create an account" : "I have an account"}
            </button>
          </div>
          <small>
            Local projects stay on this device until you explicitly upload one.
          </small>
        </form>
      </main>
    </div>
  );
}

function localSummary() {
  try {
    const t = localStorage.getItem(LOCAL_KEY);
    if (!t) return null;
    const d = JSON.parse(t) as {
      editorVersion?: number;
      model?: { nodes?: unknown[] };
    };
    if (d.editorVersion !== 2 || !Array.isArray(d.model?.nodes)) return null;
    return { nodes: d.model!.nodes!.length, text: t };
  } catch {
    return null;
  }
}

/** Version document: the parsed (normalised) model, so an archive manifest can be compared with it byte for byte. */
export const toDocument = (model: unknown) => distributedSchema.parse(model);

function Home({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [ws, setWs] = useState<Workspace[]>([]);
  const [sel, setSel] = useState("");
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [name, setName] = useState("");
  const [wsName, setWsName] = useState("");
  const [err, setErr] = useState("");
  const [seed, setSeed] = useState<"example" | "local">("example");
  const local = localSummary();
  const load = useCallback(async () => {
    try {
      const list = await api.workspaces();
      setWs(list);
      setSel((s) => s || list[0]?.id || "");
    } catch (e) {
      setErr(msg(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (!sel) return setProjects([]);
    api
      .projects(sel)
      .then(setProjects)
      .catch((e) => setErr(msg(e)));
  }, [sel]);
  const create = async () => {
    setErr("");
    try {
      const model =
        seed === "local" && local
          ? (JSON.parse(local.text) as { model: unknown; layout: unknown })
          : null;
      const base = model ? model.model : scenario(1);
      const doc = toDocument(base);
      const layout = model
        ? model.layout
        : doc.nodes.map((n, i) => ({ id: n.id, x: i * 276, y: 0 }));
      const p = await api.createProject(sel, name.trim() || "Untitled project");
      await api.saveVersion(
        sel,
        p.id,
        doc,
        { layout },
        model ? "Uploaded from local project" : "Initial version",
      );
      location.hash = `#/w/${sel}/p/${p.id}`;
    } catch (e) {
      setErr(msg(e));
    }
  };
  return (
    <>
      <header className="top row">
        <Brand />
        <NavTabs current="projects" />
        <span style={{ flex: 1 }} />
        <small data-testid="whoami">
          {user.display_name} · {user.email}
        </small>
        <ThemeButton />
        <button onClick={onLogout}>
          <LogOut size={14} /> Sign out
        </button>
      </header>
      <main className="homegrid">
        {err && (
          <p className="err wide" role="alert">
            {err}
          </p>
        )}
        <div className="homeside">
          <section className="card">
            <h3>Workspace</h3>
            <div className="row">
              <select
                aria-label="Workspace"
                value={sel}
                onChange={(e) => setSel(e.target.value)}
              >
                {ws.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="New workspace name"
                placeholder="New workspace"
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
              />
              <button
                disabled={!wsName.trim()}
                onClick={() =>
                  api
                    .createWorkspace(wsName.trim())
                    .then((w) => {
                      setWsName("");
                      setSel(w.id);
                      return load();
                    })
                    .catch((e) => setErr(msg(e)))
                }
              >
                Create workspace
              </button>
            </div>
          </section>
          {sel && (
            <section className="card">
              <h3>New collaborative project</h3>
              <div className="row">
                <input
                  aria-label="Project name"
                  placeholder="Project name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                />
                <select
                  aria-label="Start from"
                  value={seed}
                  onChange={(e) =>
                    setSeed(e.target.value as "example" | "local")
                  }
                >
                  <option value="example">Start from the example graph</option>
                  {local && (
                    <option value="local">
                      Upload a copy of my local project ({local.nodes}{" "}
                      components)
                    </option>
                  )}
                </select>
                <button className="primary" onClick={() => void create()}>
                  Create project
                </button>
              </div>
              <small>
                {seed === "local"
                  ? "Your local project is copied; it is not changed or deleted and stays available in the local studio."
                  : "Only workspace owners can create projects."}
              </small>
            </section>
          )}
        </div>
        <section className="card projects">
          <h3>Projects</h3>
          {projects.length === 0 && (
            <div className="emptystate">
              <b>No projects yet</b>
              <small>
                Create one from the panel on the right. Workspace owners can
                create projects; others see the projects shared with them.
              </small>
            </div>
          )}
          <table>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td>
                    <a
                      href={`#/w/${sel}/p/${p.id}`}
                      data-testid={"open-" + p.name}
                    >
                      {p.name}
                    </a>
                  </td>
                  <td>{p.role}</td>
                  <td>{p.head_version_id ? "has saved version" : "empty"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <small className="wide">
          <a className="link" href="?distributed">
            Open the local-only studio
          </a>{" "}
          · Serial (v1) projects are local only.
        </small>
      </main>
    </>
  );
}

function Workbench({
  user,
  w,
  p,
  onLogout,
}: {
  user: User;
  w: string;
  p: string;
  onLogout: () => void;
}) {
  const [proj, setProj] = useState<
    (ProjectRow & { workspace_id: string }) | null
  >(null);
  const [err, setErr] = useState("");
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    api
      .project(w, p)
      .then(setProj)
      .catch((e) => setErr(msg(e)));
  }, [w, p, epoch]);
  if (err)
    return (
      <main className="splash">
        <p className="err" role="alert">
          {err === "Project not found" || /not found/i.test(err)
            ? "This project does not exist or you no longer have access."
            : err}
        </p>
        <a href="#">Back to projects</a>
      </main>
    );
  if (!proj)
    return (
      <main className="splash" aria-busy="true">
        <span className="spin" aria-hidden="true" />
        <p>Opening project…</p>
      </main>
    );
  return (
    <Session
      key={epoch}
      user={user}
      w={w}
      proj={proj}
      onLogout={onLogout}
      reset={() => setEpoch((e) => e + 1)}
    />
  );
}

function Session({
  user,
  w,
  proj,
  onLogout,
  reset,
}: {
  user: User;
  w: string;
  proj: ProjectRow;
  onLogout: () => void;
  reset: () => void;
}) {
  const collab = useCollab(w, proj.id, user.id, proj.role);
  const [dialog, setDialog] = useState<"share" | "history" | "archives" | null>(
    null,
  );
  const [head, setHead] = useState<
    (VersionRow & { document: Record<string, unknown> }) | null
  >(null);
  const [outcome, setOutcome] = useState<{
    result: DistributedResult;
    stale: boolean;
    phase: string;
  } | null>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState(proj.name);
  // Test hook for scripts/collab-browser.mjs, present only with ?e2e in the URL: it can sever the socket, nothing else.
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("e2e")) return;
    (window as unknown as Record<string, unknown>)["__archflow"] = {
      drop: () => collab.drop(),
      status: () => collab.status,
    };
  });
  const refreshHead = useCallback(async () => {
    const list = await api.versions(w, proj.id).catch(() => []);
    const h = list.find((v) => v.is_head);
    setHead(h ? await api.version(w, proj.id, h.id).catch(() => null) : null);
  }, [w, proj.id]);
  useEffect(() => void refreshHead(), [refreshHead]);

  // A refused write after a role change: drop the unauthorised replica and reopen with the server's truth.
  useEffect(() => {
    if (collab.denied === 4403) {
      void clearReplica(replicaKey(user.id, proj.id)).then(() => reset());
    }
  }, [collab.denied, user.id, proj.id, reset]);

  if (collab.denied === 4401 || collab.denied === 4440)
    return (
      <main className="accessEnded">
        <section className="accessCard">
          <h1>Access ended</h1>
          <p className="err" role="alert" data-testid="access-lost">
            Access to this project has ended: your membership was revoked or
            your session expired. Unsynced edits made on this device are kept
            locally but cannot be sent.
          </p>
          <div className="row">
            <a href="#">Back to projects</a>
            <button onClick={onLogout}>Sign out</button>
          </div>
        </section>
      </main>
    );
  if (!collab.doc)
    return (
      <main data-testid="loading">
        Loading shared document… <small>{collab.status}</small>
      </main>
    );

  const draftDoc = (() => {
    try {
      return toDocument(collab.doc!.model);
    } catch {
      return null;
    }
  })();
  const dirty =
    !head ||
    !draftDoc ||
    canonicalJson(draftDoc) !== canonicalJson(head.document);
  const valid = (() => {
    try {
      parseGraph(collab.doc!.model);
      return true;
    } catch {
      return false;
    }
  })();
  const save = async () => {
    setNote("");
    if (!draftDoc)
      return setNote("The draft is structurally invalid and cannot be saved.");
    try {
      const v = await api.saveVersion(
        w,
        proj.id,
        draftDoc,
        { layout: collab.doc!.layout },
        "Saved from editor",
      );
      setNote(
        `Saved version ${v.number}${valid ? "" : " (draft does not pass the simulation contract; it cannot be run)"}`,
      );
      await refreshHead();
    } catch (e) {
      setNote(msg(e));
    }
  };
  const archive = async () => {
    if (!outcome || outcome.stale || !draftDoc || !valid) return;
    setNote("");
    try {
      let version = head && !dirty ? head : null;
      if (!version) {
        const v = await api.saveVersion(
          w,
          proj.id,
          draftDoc,
          { layout: collab.doc!.layout },
          "Saved for archive",
        );
        version = { ...v, document: draftDoc as never };
        await refreshHead();
      }
      const result = outcome.result as unknown as Record<string, unknown>;
      const payload = {
        manifest: result["manifest"],
        result,
        fingerprint: await fingerprint(result),
        engine: ENGINE,
        producer: "client",
      };
      const a = await api.saveArchive(w, proj.id, {
        version_id: version.id,
        title: `Run of version ${version.number}`,
        kind: "experiment",
        engine: ENGINE,
        seeds: [Number((draftDoc as { seed: number }).seed)],
        payload,
      });
      setNote(
        `Archived "${a.title}" (client-submitted result, ${a.manifest_bound ? "manifest bound to version" : "manifest NOT bound to version"})`,
      );
    } catch (e) {
      setNote(msg(e));
    }
  };

  const bar = (
    <div className="collabbar" data-testid="collabbar">
      <a href="#" title="Back to projects" aria-label="Back to projects">
        <ArrowLeft size={14} />
      </a>
      <strong data-testid="project-name">{name}</strong>
      <StatusChip collab={collab} />
      <span className="chip" data-testid="role">
        {collab.role}
      </span>
      <span
        className={"chip " + (dirty ? "warn" : "ok")}
        data-testid="revision"
        title={
          head ? "Latest saved version: " + head.number : "No saved version"
        }
      >
        {head
          ? dirty
            ? `Unsaved changes since v${head.number}`
            : `At v${head.number}`
          : "No saved version"}
      </span>
      <span
        className="avatars"
        data-testid="presence"
        title={collab.peers.length + " connected"}
      >
        {collab.peers.map((q) => (
          <b
            key={q.clientId}
            style={{ background: q.color }}
            title={`${q.name} (${q.role})${q.self ? " · you" : ""}`}
            data-testid={"peer-" + q.userId}
          >
            {initials(q.name)}
          </b>
        ))}
      </span>
      <button
        disabled={collab.role === "viewer" || !dirty}
        onClick={() => void save()}
        data-testid="save-version"
      >
        <Save size={14} /> Save version
      </button>
      <button onClick={() => setDialog("history")} data-testid="open-history">
        <History size={14} /> History
      </button>
      <button onClick={() => setDialog("archives")} data-testid="open-archives">
        <Archive size={14} /> Archives
      </button>
      <button
        disabled={
          collab.role === "viewer" ||
          !outcome ||
          outcome.stale ||
          outcome.phase !== "Completed" ||
          !valid
        }
        onClick={() => void archive()}
        title="Stores this result; it is a client-submitted record, not a server-verified computation"
        data-testid="archive-result"
      >
        <Cloud size={14} /> Archive result
      </button>
      {collab.role === "owner" && (
        <button onClick={() => setDialog("share")} data-testid="open-share">
          <Share2 size={14} /> Share
        </button>
      )}
      {note && (
        <small role="status" data-testid="note">
          {note}
        </small>
      )}
    </div>
  );
  void setName;
  return (
    <>
      <ReactFlowProvider>
        <GraphStudio
          collab={collab}
          bar={bar}
          banner={
            collab.status === "offline" || collab.status === "closed" ? (
              <div className="syncbanner warn" aria-live="polite">
                <b>Working offline.</b> Edits are kept on this device and merge
                when the connection returns. Other people cannot see them yet.
              </div>
            ) : collab.role === "viewer" ? (
              <div className="syncbanner" aria-live="polite">
                <b>Read-only.</b> You can inspect the architecture and run
                simulations locally; editing and saving are disabled for your
                role.
              </div>
            ) : null
          }
          onOutcome={setOutcome}
        />
      </ReactFlowProvider>
      {dialog === "share" && (
        <Share
          w={w}
          p={proj.id}
          me={user.id}
          onClose={() => setDialog(null)}
          onRename={setName}
          name={name}
        />
      )}
      {dialog === "history" && (
        <History_ w={w} p={proj.id} onClose={() => setDialog(null)} />
      )}
      {dialog === "archives" && (
        <Archives w={w} p={proj.id} onClose={() => setDialog(null)} />
      )}
    </>
  );
}

function StatusChip({ collab }: { collab: CollabState }) {
  const s = collab.status;
  const [label, cls] =
    s === "synced"
      ? ["Synced", "ok"]
      : s === "syncing" || s === "connecting"
        ? ["Connecting…", "warn"]
        : s === "offline"
          ? ["Offline · edits kept on this device", "warn"]
          : s === "denied"
            ? ["Access denied", "bad"]
            : ["Disconnected", "warn"];
  return (
    <span
      className={"chip " + cls}
      data-testid="sync-status"
      data-status={s}
      role="status"
    >
      {label}
    </span>
  );
}

function Dialog({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={"dialog shell drawer" + (wide ? " wide" : "")}
      role="dialog"
      aria-label={title}
    >
      <div>
        <div className="drawerhead row">
          <h3>{title}</h3>
          <button onClick={onClose}>Close</button>
        </div>
        <div className="drawerbody">{children}</div>
      </div>
    </div>
  );
}

function Share({
  w,
  p,
  me,
  onClose,
  name,
  onRename,
}: {
  w: string;
  p: string;
  me: string;
  onClose: () => void;
  name: string;
  onRename: (n: string) => void;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [err, setErr] = useState("");
  const [nm, setNm] = useState(name);
  const load = useCallback(
    () =>
      api
        .members(w, p)
        .then(setMembers)
        .catch((e) => setErr(msg(e))),
    [w, p],
  );
  useEffect(() => void load(), [load]);
  const run = (f: Promise<unknown>) =>
    f
      .then(() => {
        setErr("");
        return load();
      })
      .catch((e) => setErr(msg(e)));
  return (
    <Dialog title="Share and permissions" onClose={onClose}>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <div className="row">
        <input
          aria-label="Project name"
          value={nm}
          onChange={(e) => setNm(e.target.value)}
        />
        <button
          onClick={() =>
            void api
              .rename(w, p, nm)
              .then(() => onRename(nm))
              .catch((e) => setErr(msg(e)))
          }
        >
          Rename
        </button>
      </div>
      <table>
        <tbody>
          {members.map((m) => (
            <tr key={m.user_id} data-testid={"member-" + m.email}>
              <td>
                {m.display_name}
                <br />
                <small>{m.email}</small>
              </td>
              <td>
                <select
                  aria-label={"Role of " + m.email}
                  value={m.role}
                  onChange={(e) =>
                    void run(
                      api.setRole(w, p, m.user_id, e.target.value as Role),
                    )
                  }
                >
                  <option value="owner">owner</option>
                  <option value="editor">editor</option>
                  <option value="viewer">viewer</option>
                </select>
              </td>
              <td>
                <button
                  disabled={m.user_id === me}
                  onClick={() => void run(api.removeMember(w, p, m.user_id))}
                >
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <input
          aria-label="Invite by email"
          placeholder="Invite by email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <select
          aria-label="Invite role"
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
        >
          <option value="editor">editor</option>
          <option value="viewer">viewer</option>
          <option value="owner">owner</option>
        </select>
        <button
          onClick={() =>
            void run(api.addMember(w, p, email, role).then(() => setEmail("")))
          }
        >
          Add
        </button>
      </div>
      <dl className="roles">
        <div>
          <dt>owner</dt>
          <dd>edit, save, archive, share and change roles</dd>
        </div>
        <div>
          <dt>editor</dt>
          <dd>edit, save versions and archive results</dd>
        </div>
        <div>
          <dt>viewer</dt>
          <dd>read-only: view, run locally, no edits or saves</dd>
        </div>
      </dl>
      <small>
        The person must already have an account. Roles are enforced by the
        server on every request and on the live connection.
      </small>
    </Dialog>
  );
}

function History_({
  w,
  p,
  onClose,
}: {
  w: string;
  p: string;
  onClose: () => void;
}) {
  const [list, setList] = useState<VersionRow[] | null>(null);
  const [err, setErr] = useState("");
  const [view, setView] = useState<{
    row: VersionRow;
    changes: Change[] | null;
    nodes: number;
    links: number;
  } | null>(null);
  useEffect(
    () =>
      void api
        .versions(w, p)
        .then(setList)
        .catch((e) => {
          setList([]);
          setErr(msg(e));
        }),
    [w, p],
  );
  const inspect = async (v: VersionRow) => {
    setErr("");
    try {
      const cur = await api.version(w, p, v.id);
      const prevRow = (list ?? []).find((x) => x.number === v.number - 1);
      const prev = prevRow ? await api.version(w, p, prevRow.id) : null;
      const d = cur.document as unknown as {
        model?: { nodes?: unknown[]; edges?: unknown[] };
      };
      setView({
        row: v,
        changes: prev
          ? diff(
              (prev.document as { model?: unknown }).model,
              (cur.document as { model?: unknown }).model,
            )
          : null,
        nodes: d.model?.nodes?.length ?? 0,
        links: d.model?.edges?.length ?? 0,
      });
    } catch (e) {
      setErr(msg(e));
    }
  };
  return (
    <Dialog title="Version history" onClose={onClose}>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {list === null ? (
        <p className="state" aria-busy="true">
          <span className="spin" aria-hidden="true" /> Loading versions…
        </p>
      ) : list.length === 0 ? (
        <div className="emptystate">
          <b>No saved versions</b>
          <small>
            Use Save version to freeze the shared draft. Saved versions are
            immutable.
          </small>
        </div>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>Version</th>
              <th>Saved</th>
              <th>Message</th>
              <th>Content hash</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((v) => (
              <tr key={v.id} data-testid={"version-" + v.number}>
                <td>
                  v{v.number}
                  {v.is_head ? " (head)" : ""}
                </td>
                <td>{new Date(v.created_at).toLocaleString()}</td>
                <td>{v.message}</td>
                <td>
                  <code>{v.content_hash.slice(0, 12)}</code>
                </td>
                <td>
                  <button onClick={() => void inspect(v)}>Inspect</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {view && (
        <section className="revview" aria-label={"Version " + view.row.number}>
          <h4>
            v{view.row.number} · read-only · {view.nodes} components ·{" "}
            {view.links} links
          </h4>
          <small>
            Full hash <code>{view.row.content_hash}</code>
          </small>
          {view.changes === null ? (
            <p>First version: nothing to compare against.</p>
          ) : view.changes.length === 0 ? (
            <p>No architecture differences from v{view.row.number - 1}.</p>
          ) : (
            <table className="ledger diff">
              <thead>
                <tr>
                  <th>Change since v{view.row.number - 1}</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {view.changes.slice(0, 200).map((c) => (
                  <tr key={c.path} className={c.kind}>
                    <td>{c.path}</td>
                    <td>{c.from ?? "—"}</td>
                    <td>{c.to ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      <small>
        Versions are immutable. The shared draft can be ahead of the latest
        version. Inspecting never changes a version or the shared draft.
      </small>
    </Dialog>
  );
}

function Archives({
  w,
  p,
  onClose,
}: {
  w: string;
  p: string;
  onClose: () => void;
}) {
  const [list, setList] = useState<ArchiveRow[] | null>(null);
  const [err, setErr] = useState("");
  const [verdicts, setVerdicts] = useState<Record<string, Verdict | "running">>(
    {},
  );
  useEffect(
    () =>
      void api
        .archives(w, p)
        .then(setList)
        .catch((e) => {
          setList([]);
          setErr(msg(e));
        }),
    [w, p],
  );
  const verify = async (a: ArchiveRow) => {
    setVerdicts((v) => ({ ...v, [a.id]: "running" }));
    try {
      const full = await api.archive(w, p, a.id);
      const v = await verifyArchive(
        full.payload as { manifest?: unknown; fingerprint?: unknown },
      );
      setVerdicts((x) => ({ ...x, [a.id]: v }));
    } catch (e) {
      setVerdicts((x) => ({
        ...x,
        [a.id]: { state: "invalid", reason: msg(e) },
      }));
    }
  };
  const verdictText = (v: Verdict | "running" | undefined) =>
    !v
      ? "Not verified"
      : v === "running"
        ? "Replaying…"
        : v.state === "verified"
          ? "Replay reproduced the stored fingerprint (verified by this browser)"
          : v.state === "mismatch"
            ? "Replay DOES NOT match the stored fingerprint"
            : "Cannot verify: " + v.reason;
  return (
    <Dialog title="Experiment archives" onClose={onClose} wide>
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {list === null ? (
        <p className="state" aria-busy="true">
          <span className="spin" aria-hidden="true" /> Loading archives…
        </p>
      ) : list.length === 0 ? (
        <div className="emptystate">
          <b>No archived results</b>
          <small>
            Complete a run, then use Archive result to keep an immutable,
            replay-verifiable record.
          </small>
        </div>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>Title</th>
              <th>Version</th>
              <th>Revision</th>
              <th>Provenance</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id} data-testid={"archive-" + a.id}>
                <td>
                  {a.title}
                  <br />
                  <small>
                    {a.engine} · {(a.payload_bytes / 1024).toFixed(1)} KiB
                  </small>
                </td>
                <td>v{a.version_number}</td>
                <td>
                  <span
                    className={"revision " + a.revision_status}
                    data-testid="revision-status"
                  >
                    {a.revision_status === "current"
                      ? "Current revision"
                      : "Earlier revision"}
                  </span>
                </td>
                <td>
                  <small>
                    client-submitted · manifest{" "}
                    {a.manifest_bound
                      ? "bound to v" + a.version_number
                      : "not bound"}
                  </small>
                  <br />
                  <small data-testid="verdict">
                    {verdictText(verdicts[a.id])}
                  </small>
                </td>
                <td>
                  <button onClick={() => void verify(a)} data-testid="verify">
                    Replay and verify
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <small>
        An immutable record can still hold data the submitting client invented.
        Only a replay raises confidence, and only for the machine that ran it.
      </small>
    </Dialog>
  );
}
