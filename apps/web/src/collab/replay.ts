/**
 * Verification of an archived experiment by re-execution in this browser. This is the only thing that can raise an
 * archive above "client-submitted": the server cannot run the engine. The result is a statement about THIS replay,
 * made by this client, not a server attestation (docs/collab/archive-trust.md).
 */
import { parseGraph } from "@archflow/contracts";
import { Distributed } from "@archflow/simulation-engine";
import { canonicalJson } from "@archflow/collab";

export const ENGINE = "distributed-v2.1";

export async function sha256(text: string) {
  const d = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(d)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Everything except the event trace, which is bulky and derived from the same run. */
export function core(result: Record<string, unknown>) {
  const { trace: _trace, ...rest } = result;
  void _trace;
  return rest;
}

export async function fingerprint(result: Record<string, unknown>) {
  return sha256(canonicalJson(core(result)));
}

export async function replay(manifest: unknown, signal?: AbortSignal) {
  const sim = new Distributed(parseGraph(manifest));
  let n = 0;
  while (!sim.inspect().reason) {
    sim.batch(4096);
    if (++n % 8 === 0) {
      await new Promise((r) => setTimeout(r));
      if (signal?.aborted) throw new Error("Replay cancelled");
    }
  }
  return sim.result() as unknown as Record<string, unknown>;
}

export type Verdict =
  | { state: "verified"; fingerprint: string }
  | { state: "mismatch"; expected: string; actual: string }
  | { state: "invalid"; reason: string };

export async function verifyArchive(
  payload: { manifest?: unknown; fingerprint?: unknown },
  signal?: AbortSignal,
): Promise<Verdict> {
  try {
    if (typeof payload.fingerprint !== "string")
      return { state: "invalid", reason: "Archive carries no fingerprint" };
    const actual = await fingerprint(await replay(payload.manifest, signal));
    return actual === payload.fingerprint
      ? { state: "verified", fingerprint: actual }
      : { state: "mismatch", expected: payload.fingerprint, actual };
  } catch (e) {
    return { state: "invalid", reason: String(e).slice(0, 200) };
  }
}
