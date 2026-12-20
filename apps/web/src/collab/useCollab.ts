import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CollabClient,
  LOCAL,
  Y,
  applyToYjs,
  createUndo,
  fromYjs,
  type EditorDoc,
  type Status,
} from "@archflow/collab";
import { api, ApiError, type Role } from "./api";
import { persist, replicaKey, restore } from "./local";

export type Peer = {
  clientId: number;
  userId: string;
  name: string;
  color: string;
  role: string;
  cursor?: { x: number; y: number };
  selection: string[];
  self: boolean;
};
export type CollabState = {
  doc: EditorDoc | null;
  status: Status;
  role: Role;
  denied: number | null;
  peers: Peer[];
  /** Local edits not yet acknowledged cannot be observed directly; offline means there may be some. */
  pendingOffline: boolean;
  commit(next: EditorDoc): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  setCursor(p: { x: number; y: number } | null): void;
  setSelection(ids: string[]): void;
  /** Test and diagnostics hook: drops the socket without closing the replica. */
  drop(): void;
  readonly client: CollabClient | null;
};

const palette = [
  "#7c8cff",
  "#55d7ba",
  "#ffb454",
  "#ff7a90",
  "#c792ea",
  "#6cc6ff",
  "#a5d86e",
  "#f2cc60",
];
const colorFor = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length]!;
};

function socketUrl() {
  const u = new URL("/collab/ws", location.href);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

/**
 * One replica of a shared project. React state is a projection of the Yjs document; edits flow
 * editor -> applyToYjs(LOCAL) -> Yjs -> observer -> editor state. The observer compares against the last
 * projection so a local edit that the editor already shows does not trigger a second render loop.
 */
export function useCollab(
  workspaceId: string,
  projectId: string,
  userId: string,
  initialRole: Role,
): CollabState {
  const [doc, setDoc] = useState<EditorDoc | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [role, setRole] = useState<Role>(initialRole);
  const [denied, setDenied] = useState<number | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [undoState, setUndoState] = useState({ undo: false, redo: false });
  const ref = useRef<{
    client: CollabClient;
    undo: Y.UndoManager;
  } | null>(null);
  const last = useRef("");
  const roleRef = useRef(role);
  roleRef.current = role;

  useEffect(() => {
    let dead = false;
    let stop = () => {};
    const ydoc = new Y.Doc();
    const client = new CollabClient({
      url: socketUrl(),
      doc: ydoc,
      getTicket: async () => {
        try {
          const t = await api.ticket(workspaceId, projectId);
          if (!dead) setRole(t.role);
          return t.ticket;
        } catch (e) {
          if (e instanceof ApiError && e.status === 0) throw e;
          throw e;
        }
      },
    });
    const undo = createUndo(ydoc);
    ref.current = { client, undo };
    const project = () => {
      const next = fromYjs(ydoc);
      const text = next ? JSON.stringify(next) : "";
      if (text === last.current) return;
      last.current = text;
      setDoc(next);
    };
    const sync = () =>
      setUndoState({ undo: undo.canUndo(), redo: undo.canRedo() });
    ydoc.on("afterTransaction", project);
    undo.on("stack-item-added", sync);
    undo.on("stack-item-popped", sync);
    const awareness = () =>
      setPeers(
        [...client.awareness.getStates().entries()].flatMap(([id, s]) => {
          const u = (s as { user?: Record<string, string> }).user;
          if (!u?.["id"]) return [];
          const st = s as Peer & {
            cursor?: Peer["cursor"];
            selection?: string[];
          };
          return [
            {
              clientId: id,
              userId: String(u["id"]),
              name: String(u["name"] ?? ""),
              color: String(u["color"] ?? "#888888"),
              role: String(u["role"] ?? ""),
              ...(st.cursor ? { cursor: st.cursor } : {}),
              selection: st.selection ?? [],
              self: id === ydoc.clientID,
            },
          ];
        }),
      );
    client.awareness.on("change", awareness);
    // The socket enforces roles server-side; this poll only keeps the interface honest between kicks.
    const poll = setInterval(() => {
      api
        .project(workspaceId, projectId)
        .then((p) => !dead && setRole(p.role))
        .catch((e) => {
          if (
            !dead &&
            e instanceof ApiError &&
            (e.status === 404 || e.status === 401)
          )
            setDenied(4440);
        });
    }, 4000);
    const off = client.onStatus((s) => {
      setStatus(s);
      setDenied(client.denied);
    });
    void (async () => {
      await restore(ydoc, replicaKey(userId, projectId));
      if (dead) return;
      project();
      stop = persist(ydoc, replicaKey(userId, projectId));
      client.awareness.setLocalStateField("user", {
        color: colorFor(userId),
      });
      client.connect();
    })();
    return () => {
      dead = true;
      clearInterval(poll);
      off();
      stop();
      client.awareness.off("change", awareness);
      undo.destroy();
      client.destroy();
      ref.current = null;
      last.current = "";
    };
  }, [workspaceId, projectId, userId]);

  const commit = useCallback((next: EditorDoc) => {
    const r = ref.current;
    if (!r || roleRef.current === "viewer") return;
    applyToYjs(r.client.doc, next, LOCAL);
  }, []);

  return useMemo(
    () => ({
      doc,
      status,
      role,
      denied,
      peers,
      pendingOffline: status !== "synced",
      commit,
      undo: () => {
        ref.current?.undo.undo();
      },
      redo: () => {
        ref.current?.undo.redo();
      },
      canUndo: undoState.undo && role !== "viewer",
      canRedo: undoState.redo && role !== "viewer",
      setCursor: (p) =>
        ref.current?.client.awareness.setLocalStateField("cursor", p),
      setSelection: (ids) =>
        ref.current?.client.awareness.setLocalStateField("selection", ids),
      drop: () => ref.current?.client.drop(),
      get client() {
        return ref.current?.client ?? null;
      },
    }),
    [doc, status, role, denied, peers, undoState, commit],
  );
}
