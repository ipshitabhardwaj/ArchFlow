import { describe, expect, test } from "vitest";
// @ts-expect-error plain ESM script without types
import { waitReady } from "../scripts/readiness.mjs";

const clock = () => {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
};
describe("bounded readiness polling", () => {
  test("returns immediately when every endpoint is ready", async () => {
    const c = clock();
    const r = await waitReady({
      endpoints: ["a", "b"],
      probe: async () => ({ ok: true, detail: "HTTP 200" }),
      ...c,
    });
    expect(r).toMatchObject({ ok: true, attempts: 1 });
  });
  test("rides out a transient 502 after restart and then succeeds", async () => {
    const c = clock();
    let n = 0;
    const logs: string[] = [];
    const r = await waitReady({
      endpoints: ["/api/readyz"],
      probe: async () =>
        ++n < 4
          ? { ok: false, detail: "HTTP 502" }
          : { ok: true, detail: "HTTP 200" },
      log: (m: string) => logs.push(m),
      ...c,
    });
    expect(r).toMatchObject({ ok: true, attempts: 4 });
    expect(logs.some((l) => l.includes("HTTP 502"))).toBe(true);
    expect(logs.at(-1)).toContain("HTTP 200");
  });
  test("is bounded: gives up within the timeout and reports each endpoint's last state", async () => {
    const c = clock();
    const r = await waitReady({
      endpoints: ["web", "api"],
      timeoutMs: 10000,
      probe: async (u: string) =>
        u === "web"
          ? { ok: true, detail: "HTTP 200" }
          : { ok: false, detail: "ECONNREFUSED" },
      ...c,
    });
    expect(r.ok).toBe(false);
    expect(c.now()).toBeLessThanOrEqual(10000);
    expect(r.report).toEqual(["web: HTTP 200", "api: ECONNREFUSED"]);
  });
  test("backs off but never beyond the maximum interval", async () => {
    const waits: number[] = [];
    let t = 0;
    await waitReady({
      endpoints: ["x"],
      timeoutMs: 30000,
      probe: async () => ({ ok: false, detail: "down" }),
      now: () => t,
      sleep: async (ms: number) => {
        waits.push(ms);
        t += ms;
      },
    });
    expect(Math.max(...waits)).toBeLessThanOrEqual(2000);
    expect(waits[0]).toBe(500);
  });
});
