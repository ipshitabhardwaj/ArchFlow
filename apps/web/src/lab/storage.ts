import { decodeSpec, hash, limits, frozen, type Trial } from "./model";
export type Stored = {
  id: string;
  body: string;
  sum: string;
  bytes: number;
  version: 1;
};
export async function pack(t: Trial): Promise<Stored> {
  if (t.status === "queued" || t.status === "running")
    throw Error("Only stopped runs can be archived");
  const body = JSON.stringify(t),
    bytes = new TextEncoder().encode(body).length;
  if (bytes > 8 * 1024 * 1024)
    throw Error("Run exceeds 8 MiB. Export before closing.");
  return { id: t.id, version: 1, bytes, body, sum: await hash(body) };
}
export async function unpack(record: Stored) {
  if (
    !record ||
    record.version !== 1 ||
    typeof record.body !== "string" ||
    record.body.length > 8388608 ||
    (await hash(record.body)) !== record.sum
  )
    throw Error("Damaged experiment");
  const t = JSON.parse(record.body) as Trial;
  t.spec = decodeSpec(t.spec);
  if (
    t.id !== record.id ||
    !Array.isArray(t.reps) ||
    t.reps.length > t.spec.seeds.length ||
    t.reps.some(
      (r, i) =>
        r.seed !== t.spec.seeds[i] ||
        (r.resilience?.bins.length ?? 0) > 200 ||
        (r.resilience?.transitions.length ?? 0) > 512 ||
        r.series.length > limits.samples ||
        r.trace.length > limits.events,
    )
  )
    throw Error("Invalid history");
  if (
    t.status === "completed" &&
    (t.reps.length !== t.spec.seeds.length ||
      t.reps.some((r) => r.status !== "completed"))
  )
    throw Error("Incomplete record");
  return frozen(t);
}
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("archflow.experiments", 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("runs"))
        db.createObjectStore("runs", { keyPath: "id" });
      // Older runs remain untouched. v2 adds a size index.
      const store = req.transaction!.objectStore("runs");
      if (!store.indexNames.contains("bytes"))
        store.createIndex("bytes", "bytes");
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () =>
      reject(Error("Close another experiment tab to finish migration."));
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
  });
}
export async function historyLoad() {
  const db = await open();
  const data = await new Promise<Stored[]>((resolve, reject) => {
    const req = db.transaction("runs").objectStore("runs").getAll();
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  }).finally(() => db.close());
  const runs: Trial[] = [],
    bad: string[] = [];
  for (const record of data)
    try {
      runs.push(await unpack(record));
    } catch {
      bad.push(record.id);
    }
  return {
    runs: runs.sort((a, b) => b.created.localeCompare(a.created)),
    bad,
    bytes: data.reduce(
      (s, d) => s + (Number.isFinite(d.bytes) ? d.bytes : 0),
      0,
    ),
  };
}
export async function persist(item: Stored | string) {
  const db = await open();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("runs", "readwrite"),
      store = tx.objectStore("runs");
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        tx.error ?? Error("History limit reached. Export or remove a run."),
      );
    if (typeof item === "string") {
      store.delete(item);
      return;
    }
    const check = store.index("bytes").getAllKeys(),
      keys = store.index("bytes").openKeyCursor();
    let used = 0;
    keys.onsuccess = () => {
      const cursor = keys.result;
      if (cursor) {
        used += Number(cursor.key);
        cursor.continue();
        return;
      }
      if (
        check.result.length >= limits.records ||
        used + item.bytes > limits.bytes
      ) {
        tx.abort();
        return;
      }
      store.add(item);
    };
  }).finally(() => db.close());
}
