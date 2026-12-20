/**
 * Browser-side persistence of a shared document replica, so edits made offline survive a reload and are merged
 * (never overwritten) on the next connection. Stored per user and project; cleared on logout.
 */
import { Y } from "@archflow/collab";

const DB = "archflow-collab";
const STORE = "replicas";
const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const tx = async <T>(
  mode: IDBTransactionMode,
  f: (s: IDBObjectStore) => IDBRequest<T>,
) => {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = f(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
};
export const replicaKey = (user: string, project: string) =>
  `${user}:${project}`;

export async function restore(doc: Y.Doc, key: string): Promise<boolean> {
  try {
    const data = await tx<Uint8Array | undefined>("readonly", (s) =>
      s.get(key),
    );
    if (!data) return false;
    Y.applyUpdate(doc, data, "local-restore");
    return true;
  } catch {
    return false;
  }
}

/** Debounced write of the whole replica. Returns a stop function that flushes once. */
export function persist(doc: Y.Doc, key: string, delay = 300) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    timer = undefined;
    void tx("readwrite", (s) => s.put(Y.encodeStateAsUpdate(doc), key)).catch(
      () => undefined,
    );
  };
  const on = () => {
    timer ??= setTimeout(write, delay);
  };
  doc.on("update", on);
  return () => {
    doc.off("update", on);
    if (timer) {
      clearTimeout(timer);
      write();
    }
  };
}

export async function clearAll() {
  try {
    await tx("readwrite", (s) => s.clear());
  } catch {
    /* nothing stored */
  }
}

/** Drops one replica, e.g. after the server refused its edits because the role changed. */
export async function clearReplica(key: string) {
  try {
    await tx("readwrite", (s) => s.delete(key));
  } catch {
    /* nothing stored */
  }
}
