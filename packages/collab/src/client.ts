import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import {
  CLOSE,
  MSG_AWARENESS,
  MSG_SYNC,
  awarenessFrame,
  awarenessProtocol,
  decoding,
  parseSync,
  step2Frame,
  syncStep1Frame,
  updateFrame,
} from "./protocol.js";

export type Status =
  | "idle"
  | "connecting"
  | "syncing"
  | "synced"
  | "offline"
  | "denied"
  | "closed";
type WS = {
  binaryType: string;
  readyState: number;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onerror: ((e: unknown) => void) | null;
};
export type Options = {
  url: string;
  /** Fetches a fresh single-use ticket for every connection attempt. */
  getTicket: () => Promise<string>;
  doc?: Y.Doc;
  WebSocketImpl?: new (url: string) => WS;
  minDelayMs?: number;
  maxDelayMs?: number;
};

const REMOTE = Symbol("remote");

/**
 * A replica. Edits are applied to the local doc immediately and are never lost while offline:
 * every reconnect runs a full state-vector exchange, so offline work merges via the CRDT.
 */
export class CollabClient {
  readonly doc: Y.Doc;
  readonly awareness: Awareness;
  status: Status = "idle";
  denied: number | null = null;
  reconnects = 0;
  private ws: WS | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private wantOnline = false;
  private listeners = new Set<(s: Status) => void>();
  private closeWaiters: (() => void)[] = [];
  private readonly onDoc: (u: Uint8Array, origin: unknown) => void;
  private readonly onAware: (
    c: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => void;

  constructor(private readonly o: Options) {
    this.doc = o.doc ?? new Y.Doc();
    this.awareness = new Awareness(this.doc);
    this.onDoc = (u, origin) => {
      if (origin !== REMOTE && this.open()) this.ws!.send(updateFrame(u));
    };
    this.onAware = ({ added, updated, removed }, origin) => {
      if (origin !== REMOTE && this.open())
        this.ws!.send(
          awarenessFrame(this.awareness, [...added, ...updated, ...removed]),
        );
    };
    this.doc.on("update", this.onDoc);
    this.awareness.on("update", this.onAware);
  }

  onStatus(f: (s: Status) => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private set(s: Status) {
    if (this.status === s) return;
    this.status = s;
    for (const f of this.listeners) f(s);
  }

  private open() {
    return (
      !!this.ws &&
      this.ws.readyState === 1 &&
      (this.status === "syncing" || this.status === "synced")
    );
  }

  connect() {
    this.wantOnline = true;
    if (this.ws || this.timer) return;
    void this.dial();
  }

  private async dial() {
    this.timer = null;
    this.set("connecting");
    let ticket: string;
    try {
      ticket = await this.o.getTicket();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401 || status === 403 || status === 404)
        return this.deny(CLOSE.unauthorized);
      return this.retry();
    }
    if (!this.wantOnline) return;
    const Impl =
      this.o.WebSocketImpl ??
      (globalThis as unknown as { WebSocket: new (u: string) => WS }).WebSocket;
    const ws = new Impl(this.o.url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", ticket }));
      this.set("syncing");
      ws.send(syncStep1Frame(this.doc));
      ws.send(awarenessFrame(this.awareness, [this.doc.clientID]));
    };
    ws.onmessage = (e) =>
      this.message(ws, new Uint8Array(e.data as ArrayBuffer));
    ws.onerror = () => undefined;
    ws.onclose = (e) => {
      if (this.ws === ws) this.ws = null;
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        [...this.awareness.getStates().keys()].filter(
          (id) => id !== this.doc.clientID,
        ),
        REMOTE,
      );
      for (const w of this.closeWaiters.splice(0)) w();
      if (!this.wantOnline) return this.set("closed");
      if (
        e.code === CLOSE.unauthorized ||
        e.code === CLOSE.forbidden ||
        e.code === CLOSE.revoked
      )
        return this.deny(e.code);
      this.retry();
    };
  }

  private message(ws: WS, data: Uint8Array) {
    try {
      const d = decoding.createDecoder(data);
      const type = decoding.readVarUint(d);
      if (type === MSG_SYNC) {
        const { kind, payload } = parseSync(d);
        if (kind === "step1") ws.send(step2Frame(this.doc, payload));
        else {
          Y.applyUpdate(this.doc, payload, REMOTE);
          if (kind === "step2") {
            this.attempt = 0;
            this.set("synced");
          }
        }
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          this.awareness,
          decoding.readVarUint8Array(d),
          REMOTE,
        );
      }
    } catch {
      ws.close(CLOSE.malformed, "malformed");
    }
  }

  private deny(code: number) {
    this.denied = code;
    this.wantOnline = false;
    this.set("denied");
  }

  private retry() {
    if (!this.wantOnline) return;
    this.set("offline");
    const min = this.o.minDelayMs ?? 250,
      max = this.o.maxDelayMs ?? 10000;
    const delay =
      Math.min(max, min * 2 ** this.attempt++) * (0.5 + Math.random() / 2);
    this.reconnects++;
    this.timer = setTimeout(() => void this.dial(), delay);
  }

  /** Simulates or performs a network drop; the client will reconnect on its own. */
  drop() {
    this.ws?.close(4000, "client drop");
  }

  /** Resolves once the current socket has closed. */
  async disconnect() {
    this.wantOnline = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    if (ws) {
      const closed = new Promise<void>((r) => this.closeWaiters.push(r));
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        [this.doc.clientID],
        REMOTE,
      );
      ws.close(1000, "bye");
      await closed;
    }
    this.set(this.denied ? "denied" : "closed");
  }

  /** Resolves when status is `synced` (or rejects on denial/timeout). */
  async whenSynced(timeoutMs = 5000) {
    if (this.status === "synced") return;
    await new Promise<void>((res, rej) => {
      const t = setTimeout(
        () => (off(), rej(new Error("sync timeout, status " + this.status))),
        timeoutMs,
      );
      const off = this.onStatus((s) => {
        if (s === "synced") (clearTimeout(t), off(), res());
        if (s === "denied")
          (clearTimeout(t), off(), rej(new Error("denied " + this.denied)));
      });
    });
  }

  destroy() {
    this.wantOnline = false;
    this.doc.off("update", this.onDoc);
    this.awareness.off("update", this.onAware);
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close(1000);
    this.awareness.destroy();
  }
}
