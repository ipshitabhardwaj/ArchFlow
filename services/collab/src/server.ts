import { createServer, type IncomingMessage, type Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  CLOSE,
  LIMITS,
  MSG_AWARENESS,
  MSG_SYNC,
  Y,
  awarenessFrame,
  awarenessProtocol,
  checkStructure,
  decodeAwareness,
  decoding,
  encodeAwareness,
  isEmpty,
  seedUpdate,
  parseSync,
  step2Frame,
  syncStep1Frame,
  updateFrame,
  type Kind,
  type Obj,
} from "@archflow/collab";
import { Backend, type Session } from "./backend.js";

export type Config = {
  backend: Backend;
  host?: string;
  port?: number;
  allowedOrigins?: string[];
  recheckMs?: number;
  flushMs?: number;
  compactUpdates?: number;
  compactBytes?: number;
  authTimeoutMs?: number;
  maxConnsPerUser?: number;
  maxConnsPerProject?: number;
  maxConns?: number;
  updatesPerSecond?: number;
  idleRoomMs?: number;
  log?: (event: string, data?: Record<string, unknown>) => void;
};

type Role = Session["role"];
type Conn = {
  ws: WebSocket;
  state: "auth" | "joining" | "ready";
  session?: Session;
  role: Role;
  room?: Room;
  awarenessId?: number;
  queue: Uint8Array[];
  queued: number;
  bucket: Bucket;
  aware: Bucket;
  failures: number;
  /** Set by kick(): the socket is closing, so frames still in flight are ignored, not re-judged and re-audited. */
  kicked?: boolean;
  authTimer?: ReturnType<typeof setTimeout>;
};

class Bucket {
  private tokens: number;
  private last = Date.now();
  constructor(
    private readonly cap: number,
    private readonly perSec: number,
  ) {
    this.tokens = cap;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(
      this.cap,
      this.tokens + ((now - this.last) / 1000) * this.perSec,
    );
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

function isNoop(update: Uint8Array): boolean {
  const d = Y.decodeUpdate(update);
  return d.structs.length === 0 && d.ds.clients.size === 0;
}

const STATE_KEYS = new Set(["user", "cursor", "selection"]);

export class Room {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly conns = new Set<Conn>();
  ready: Promise<void>;
  private pending: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSeq = 0;
  private sinceCompact = { n: 0, bytes: 0 };
  private flushing: Promise<void> = Promise.resolve();
  idleSince: number | null = null;
  degraded = false;
  aborted = false;

  constructor(
    readonly id: string,
    private readonly srv: CollabServer,
  ) {
    this.awareness.setLocalState(null);
    this.ready = this.init();
  }

  private async init() {
    const loaded = await this.srv.cfg.backend.load(this.id);
    if (loaded.snapshot)
      Y.applyUpdate(this.doc, Buffer.from(loaded.snapshot, "base64"), "load");
    this.lastSeq = loaded.through_seq;
    for (const u of loaded.updates) {
      Y.applyUpdate(this.doc, Buffer.from(u.data, "base64"), "load");
      this.lastSeq = Math.max(this.lastSeq, u.seq);
    }
    this.sinceCompact = {
      n: loaded.updates.length,
      bytes: loaded.updates.reduce((a, u) => a + u.data.length, 0),
    };
    this.doc.on("update", (u: Uint8Array, origin: unknown) => {
      for (const c of this.conns)
        if (c !== origin && c.state === "ready") c.ws.send(updateFrame(u));
      this.pending.push(u);
      this.schedule();
    });
    this.awareness.on(
      "update",
      (
        {
          added,
          updated,
          removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const frame = awarenessFrame(this.awareness, [
          ...added,
          ...updated,
          ...removed,
        ]);
        for (const c of this.conns)
          if (c !== origin && c.state === "ready") c.ws.send(frame);
      },
    );
    if (isEmpty(this.doc)) {
      const head = await this.srv.cfg.backend.head(this.id);
      if (head)
        Y.applyUpdate(
          this.doc,
          seedUpdate(
            head.kind === "distributed-v2" ? 2 : (1 as Kind),
            head.document as Obj,
            head.editor as Obj,
            head.name,
          ),
          "seed",
        );
    }
  }

  private schedule() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => void this.flush(), this.srv.flushMs);
  }

  flush(): Promise<void> {
    if (this.aborted) return Promise.resolve();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.flushing = this.flushing.then(async () => {
      if (this.aborted || !this.pending.length) return;
      const batch = this.pending.splice(0);
      const merged = Y.mergeUpdates(batch);
      try {
        const { seq } = await this.srv.cfg.backend.append(this.id, merged);
        this.lastSeq = Math.max(this.lastSeq, seq);
        this.srv.stats["persisted"] = (this.srv.stats["persisted"] ?? 0) + 1;
        this.sinceCompact.n += 1;
        this.sinceCompact.bytes += merged.byteLength;
        this.degraded = false;
        if (
          this.sinceCompact.n >= this.srv.compactUpdates ||
          this.sinceCompact.bytes >= this.srv.compactBytes
        ) {
          await this.srv.cfg.backend.compact(
            this.id,
            Y.encodeStateAsUpdate(this.doc),
            seq,
          );
          this.sinceCompact = { n: 0, bytes: 0 };
          this.srv.stats["compactions"]!++;
        }
      } catch (e) {
        this.pending.unshift(merged);
        this.degraded = true;
        this.srv.log("persist_failed", { room: this.id, error: String(e) });
        this.flushTimer = setTimeout(
          () => void this.flush(),
          Math.min(5000, this.srv.flushMs * 4),
        );
      }
    });
    return this.flushing;
  }

  /** Validates an untrusted update on a scratch copy. The live document is touched only if it passes. */
  admit(update: Uint8Array): string | null {
    const scratch = new Y.Doc();
    try {
      Y.applyUpdate(scratch, Y.encodeStateAsUpdate(this.doc));
      Y.applyUpdate(scratch, update);
      if (scratch.store.pendingStructs || scratch.store.pendingDs)
        return "unresolved dependencies";
      const c = checkStructure(scratch);
      return c.ok ? null : c.reason;
    } catch {
      return "undecodable update";
    } finally {
      scratch.destroy();
    }
  }

  abort() {
    this.aborted = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.pending = [];
  }

  async destroy() {
    await this.flush();
    this.awareness.destroy();
    this.doc.destroy();
  }
}

export class CollabServer {
  readonly http: Server;
  readonly wss: WebSocketServer;
  readonly rooms = new Map<string, Room>();
  readonly stats = {
    connections: 0,
    rejected: 0,
    applied: 0,
    compactions: 0,
    denied: 0,
  } as Record<string, number>;
  readonly flushMs: number;
  readonly compactUpdates: number;
  readonly compactBytes: number;
  private readonly conns = new Set<Conn>();
  private readonly timers: ReturnType<typeof setInterval>[] = [];

  constructor(readonly cfg: Config) {
    this.flushMs = cfg.flushMs ?? 500;
    this.compactUpdates = cfg.compactUpdates ?? 200;
    this.compactBytes = cfg.compactBytes ?? 512 * 1024;
    this.http = createServer((req, res) => {
      if (req.url === "/healthz")
        return void res
          .writeHead(200, { "content-type": "application/json" })
          .end(
            JSON.stringify({
              status: "ok",
              rooms: this.rooms.size,
              connections: this.conns.size,
            }),
          );
      if (req.url === "/readyz")
        return void cfg.backend.ready().then(
          (ok) =>
            res
              .writeHead(ok ? 200 : 503, { "content-type": "application/json" })
              .end(JSON.stringify({ status: ok ? "ready" : "unavailable" })),
          () =>
            res.writeHead(503).end(JSON.stringify({ status: "unavailable" })),
        );
      res.writeHead(404).end();
    });
    this.wss = new WebSocketServer({
      server: this.http,
      path: "/ws",
      maxPayload: LIMITS.updateBytes + 64,
      verifyClient: ({ origin }: { origin: string }) =>
        !origin ||
        !cfg.allowedOrigins?.length ||
        cfg.allowedOrigins.includes(origin),
    });
    this.wss.on("connection", (ws, req) => this.accept(ws, req));
    this.timers.push(
      setInterval(() => void this.recheck(), cfg.recheckMs ?? 5000),
    );
    this.timers.push(setInterval(() => void this.sweep(), 5000));
  }

  log(event: string, data: Record<string, unknown> = {}) {
    this.cfg.log?.(event, data);
  }

  listen(): Promise<number> {
    return new Promise((res) =>
      this.http.listen(this.cfg.port ?? 0, this.cfg.host ?? "127.0.0.1", () =>
        res((this.http.address() as { port: number }).port),
      ),
    );
  }

  async close() {
    for (const t of this.timers) clearInterval(t);
    for (const c of this.conns) c.ws.close(1001, "server shutdown");
    await Promise.all([...this.rooms.values()].map((r) => r.destroy()));
    this.rooms.clear();
    await new Promise<void>((r) => this.wss.close(() => r()));
    await new Promise<void>((r) => this.http.close(() => r()));
  }

  /** Test hook: simulates a crash. Sockets are cut and unflushed edits are lost, as after a kill -9. */
  async abort() {
    for (const t of this.timers) clearInterval(t);
    for (const r of this.rooms.values()) r.abort();
    for (const c of this.conns) c.ws.terminate();
    this.rooms.clear();
    await new Promise<void>((r) => this.wss.close(() => r()));
    await new Promise<void>(
      (r) => (this.http.closeAllConnections(), this.http.close(() => r())),
    );
  }

  private kick(c: Conn, code: number, reason: string, audit?: string) {
    // A close takes a round trip, and frames the peer already sent keep arriving meanwhile. Each of them used to
    // fail the same check and kick again: one flood produced dozens of identical audit rows and backend calls.
    if (c.kicked) return;
    c.kicked = true;
    this.stats["rejected"]!++;
    if (audit && c.session)
      void this.cfg.backend.audit(
        audit,
        "denied",
        c.session.user_id,
        c.session.project_id,
        reason,
      );
    this.log("kick", { code, reason, user: c.session?.user_id });
    c.ws.close(code, reason);
  }

  private accept(ws: WebSocket, _req: IncomingMessage) {
    this.stats["connections"]!++;
    const c: Conn = {
      ws,
      state: "auth",
      role: "viewer",
      queue: [],
      queued: 0,
      failures: 0,
      bucket: new Bucket(
        (this.cfg.updatesPerSecond ?? 60) * 2,
        this.cfg.updatesPerSecond ?? 60,
      ),
      aware: new Bucket(60, 30),
    };
    this.conns.add(c);
    c.authTimer = setTimeout(
      () =>
        c.state === "auth" && this.kick(c, CLOSE.authTimeout, "auth timeout"),
      this.cfg.authTimeoutMs ?? 5000,
    );
    ws.on(
      "message",
      (data, isBinary) => void this.onMessage(c, data as Buffer, isBinary),
    );
    ws.on("close", () => this.left(c));
    ws.on("error", () => ws.terminate());
  }

  private async onMessage(c: Conn, data: Buffer, isBinary: boolean) {
    if (c.kicked) return;
    if (c.state === "auth") return this.onAuth(c, data, isBinary);
    if (!isBinary)
      return this.kick(c, CLOSE.malformed, "text frame after auth");
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (c.state === "joining") {
      c.queued += bytes.byteLength;
      if (c.queue.length >= 64 || c.queued > 1024 * 1024)
        return this.kick(c, CLOSE.rateLimited, "queue overflow");
      c.queue.push(bytes.slice());
      return;
    }
    this.handle(c, bytes);
  }

  private async onAuth(c: Conn, data: Buffer, isBinary: boolean) {
    clearTimeout(c.authTimer);
    let ticket: string;
    try {
      if (isBinary || data.byteLength > 1024) throw new Error("bad auth frame");
      const frame = JSON.parse(data.toString("utf8")) as {
        type?: unknown;
        ticket?: unknown;
      };
      if (frame.type !== "auth" || typeof frame.ticket !== "string")
        throw new Error("bad auth frame");
      ticket = frame.ticket;
    } catch {
      return this.kick(c, CLOSE.malformed, "expected auth frame");
    }
    c.state = "joining";
    try {
      c.session = await this.cfg.backend.redeem(ticket);
    } catch {
      this.stats["denied"]!++;
      return this.kick(c, CLOSE.unauthorized, "invalid ticket");
    }
    c.role = c.session.role;
    const { project_id: pid, user_id: uid } = c.session;
    const perUser = [...this.conns].filter(
      (x) => x.session?.user_id === uid,
    ).length;
    const perProject = [...this.conns].filter(
      (x) => x.session?.project_id === pid,
    ).length;
    if (
      this.conns.size > (this.cfg.maxConns ?? 1000) ||
      perUser > (this.cfg.maxConnsPerUser ?? 10) ||
      perProject > (this.cfg.maxConnsPerProject ?? 100)
    )
      return this.kick(c, CLOSE.quota, "connection limit");
    if (c.ws.readyState !== 1) return;
    let room = this.rooms.get(pid);
    if (!room) this.rooms.set(pid, (room = new Room(pid, this)));
    try {
      await room.ready;
    } catch (e) {
      this.rooms.delete(pid);
      this.log("room_load_failed", { room: pid, error: String(e) });
      return this.kick(c, 1013, "document unavailable");
    }
    if (c.ws.readyState !== 1) return;
    room.conns.add(c);
    room.idleSince = null;
    c.room = room;
    c.state = "ready";
    c.ws.send(syncStep1Frame(room.doc));
    const ids = [...room.awareness.getStates().keys()];
    if (ids.length) c.ws.send(awarenessFrame(room.awareness, ids));
    for (const q of c.queue.splice(0)) this.handle(c, q);
  }

  private handle(c: Conn, bytes: Uint8Array) {
    const room = c.room!;
    try {
      const d = decoding.createDecoder(bytes);
      const type = decoding.readVarUint(d);
      if (type === MSG_SYNC) {
        const { kind, payload } = parseSync(d);
        if (kind === "step1") {
          if (!c.bucket.take())
            return this.kick(
              c,
              CLOSE.rateLimited,
              "rate limit",
              "collab.rate_limited",
            );
          return void c.ws.send(step2Frame(room.doc, payload));
        }
        // A viewer's client answers our sync step 1 with an empty step 2. That carries nothing and is
        // harmless; any update that adds structs or deletions is a write attempt.
        if (c.role === "viewer") {
          if (isNoop(payload)) return;
          return this.kick(
            c,
            CLOSE.forbidden,
            "read-only role",
            "collab.viewer_write",
          );
        }
        if (payload.byteLength > LIMITS.updateBytes)
          return this.kick(
            c,
            CLOSE.tooLarge,
            "update too large",
            "collab.oversize",
          );
        if (!c.bucket.take())
          return this.kick(
            c,
            CLOSE.rateLimited,
            "rate limit",
            "collab.rate_limited",
          );
        const why = room.admit(payload);
        if (why)
          return this.kick(
            c,
            why === "undecodable update" ? CLOSE.malformed : CLOSE.quota,
            why,
            why === "undecodable update"
              ? "collab.malformed"
              : "collab.rejected",
          );
        Y.applyUpdate(room.doc, payload, c);
        this.stats["applied"]!++;
      } else if (type === MSG_AWARENESS) {
        if (!c.aware.take())
          return this.kick(
            c,
            CLOSE.rateLimited,
            "rate limit",
            "collab.rate_limited",
          );
        this.onAwareness(c, decoding.readVarUint8Array(d));
      } else throw new Error("unknown message type");
    } catch {
      this.kick(c, CLOSE.malformed, "malformed message", "collab.malformed");
    }
  }

  private onAwareness(c: Conn, payload: Uint8Array) {
    if (payload.byteLength > LIMITS.awarenessBytes * 2)
      return this.kick(
        c,
        CLOSE.tooLarge,
        "awareness too large",
        "collab.oversize",
      );
    const room = c.room!;
    const out = [];
    for (const e of decodeAwareness(payload)) {
      const owner = [...room.conns].find((x) => x.awarenessId === e.clientId);
      if (e.clientId === room.doc.clientID || (owner && owner !== c))
        return this.kick(
          c,
          CLOSE.forbidden,
          "awareness id in use",
          "collab.rejected",
        );
      if (c.awarenessId !== undefined && c.awarenessId !== e.clientId)
        return this.kick(
          c,
          CLOSE.forbidden,
          "awareness id changed",
          "collab.rejected",
        );
      c.awarenessId = e.clientId;
      if (e.state === "null") {
        out.push(e);
        continue;
      }
      if (e.state.length > LIMITS.awarenessBytes)
        return this.kick(
          c,
          CLOSE.tooLarge,
          "awareness state too large",
          "collab.oversize",
        );
      const raw = JSON.parse(e.state) as Record<string, unknown> | null;
      if (
        !raw ||
        typeof raw !== "object" ||
        Array.isArray(raw) ||
        Object.keys(raw).some((k) => !STATE_KEYS.has(k))
      )
        return this.kick(
          c,
          CLOSE.malformed,
          "bad awareness state",
          "collab.malformed",
        );
      const user = (raw["user"] ?? {}) as Record<string, unknown>;
      const cur = raw["cursor"] as
        | { x?: unknown; y?: unknown }
        | null
        | undefined;
      const sel = raw["selection"];
      const color =
        typeof user["color"] === "string" &&
        /^#[0-9a-fA-F]{6}$/.test(user["color"])
          ? user["color"]
          : "#888888";
      const state: Record<string, unknown> = {
        user: {
          id: c.session!.user_id,
          name: c.session!.display_name,
          color,
          role: c.role,
        },
      };
      if (cur && Number.isFinite(cur.x) && Number.isFinite(cur.y))
        state["cursor"] = { x: Number(cur.x), y: Number(cur.y) };
      if (Array.isArray(sel))
        state["selection"] = sel
          .filter(
            (s): s is string =>
              typeof s === "string" && s.length <= LIMITS.keyLength,
          )
          .slice(0, 20);
      out.push({ ...e, state: JSON.stringify(state) });
    }
    awarenessProtocol.applyAwarenessUpdate(
      room.awareness,
      encodeAwareness(out),
      c,
    );
  }

  private left(c: Conn) {
    clearTimeout(c.authTimer);
    this.conns.delete(c);
    const room = c.room;
    if (!room) return;
    room.conns.delete(c);
    if (c.awarenessId !== undefined)
      awarenessProtocol.removeAwarenessStates(
        room.awareness,
        [c.awarenessId],
        null,
      );
    if (!room.conns.size) {
      room.idleSince = Date.now();
      void room.flush();
    }
  }

  /** Re-authorises every open connection against the API. A revoked member is cut off within recheckMs. */
  async recheck() {
    const now = Date.now();
    await Promise.all(
      [...this.conns]
        .filter((c) => c.state === "ready" && c.session)
        .map(async (c) => {
          const s = c.session!;
          if (Date.parse(s.session_expires_at) <= now)
            return this.kick(
              c,
              CLOSE.revoked,
              "session expired",
              "collab.revoked",
            );
          try {
            const r = await this.cfg.backend.check({
              session_id: s.session_id,
              project_id: s.project_id,
              user_id: s.user_id,
            });
            c.failures = 0;
            if (!r.active || !r.role)
              return this.kick(
                c,
                CLOSE.revoked,
                "access revoked",
                "collab.revoked",
              );
            c.role = r.role;
          } catch {
            if (++c.failures >= 3)
              this.kick(c, 1013, "authorization service unavailable");
          }
        }),
    );
  }

  private async sweep() {
    const now = Date.now();
    for (const [id, room] of this.rooms) {
      if (
        room.idleSince !== null &&
        now - room.idleSince > (this.cfg.idleRoomMs ?? 30000) &&
        !room.conns.size
      ) {
        this.rooms.delete(id);
        await room.destroy();
      }
    }
  }
}
