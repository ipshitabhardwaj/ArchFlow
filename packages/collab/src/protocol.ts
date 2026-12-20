import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import type * as Y from "yjs";

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;

/** WebSocket close codes shared by both ends. */
export const CLOSE = {
  malformed: 4400,
  unauthorized: 4401,
  forbidden: 4403,
  authTimeout: 4408,
  quota: 4409,
  tooLarge: 4413,
  rateLimited: 4429,
  revoked: 4440,
} as const;

export type AuthFrame = { type: "auth"; ticket: string };

export function syncStep1Frame(doc: Y.Doc): Uint8Array {
  const e = encoding.createEncoder();
  encoding.writeVarUint(e, MSG_SYNC);
  syncProtocol.writeSyncStep1(e, doc);
  return encoding.toUint8Array(e);
}

export function updateFrame(update: Uint8Array): Uint8Array {
  const e = encoding.createEncoder();
  encoding.writeVarUint(e, MSG_SYNC);
  syncProtocol.writeUpdate(e, update);
  return encoding.toUint8Array(e);
}

export function awarenessFrame(
  awareness: awarenessProtocol.Awareness,
  ids: number[],
): Uint8Array {
  const e = encoding.createEncoder();
  encoding.writeVarUint(e, MSG_AWARENESS);
  encoding.writeVarUint8Array(
    e,
    awarenessProtocol.encodeAwarenessUpdate(awareness, ids),
  );
  return encoding.toUint8Array(e);
}

export type AwarenessEntry = { clientId: number; clock: number; state: string };

/** Throws on malformed input. Never trusts lengths beyond the buffer. */
export function decodeAwareness(bytes: Uint8Array): AwarenessEntry[] {
  const d = decoding.createDecoder(bytes);
  const n = decoding.readVarUint(d);
  if (n > 8) throw new Error("too many awareness entries");
  const out: AwarenessEntry[] = [];
  for (let i = 0; i < n; i++)
    out.push({
      clientId: decoding.readVarUint(d),
      clock: decoding.readVarUint(d),
      state: decoding.readVarString(d),
    });
  if (decoding.hasContent(d)) throw new Error("trailing bytes");
  return out;
}

export function encodeAwareness(entries: AwarenessEntry[]): Uint8Array {
  const e = encoding.createEncoder();
  encoding.writeVarUint(e, entries.length);
  for (const x of entries) {
    encoding.writeVarUint(e, x.clientId);
    encoding.writeVarUint(e, x.clock);
    encoding.writeVarString(e, x.state);
  }
  return encoding.toUint8Array(e);
}

export type SyncKind = "step1" | "step2" | "update";

/** Reads the sync sub-type and payload without applying anything. */
export function parseSync(d: decoding.Decoder): {
  kind: SyncKind;
  payload: Uint8Array;
} {
  const t = decoding.readVarUint(d);
  const payload = decoding.readVarUint8Array(d);
  if (decoding.hasContent(d)) throw new Error("trailing bytes");
  if (t === syncProtocol.messageYjsSyncStep1) return { kind: "step1", payload };
  if (t === syncProtocol.messageYjsSyncStep2) return { kind: "step2", payload };
  if (t === syncProtocol.messageYjsUpdate) return { kind: "update", payload };
  throw new Error("unknown sync message");
}

export function step2Frame(doc: Y.Doc, stateVector: Uint8Array): Uint8Array {
  const e = encoding.createEncoder();
  encoding.writeVarUint(e, MSG_SYNC);
  syncProtocol.writeSyncStep2(e, doc, stateVector);
  return encoding.toUint8Array(e);
}

export { decoding, encoding, awarenessProtocol, syncProtocol };
