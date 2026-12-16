import { Distributed } from "@archflow/simulation-engine";
export type Control = {
  v: 2;
  session: string;
  id: number;
  kind: "init" | "pause" | "resume" | "step" | "cancel";
  input?: unknown;
};
let sim: Distributed,
  session = "",
  seq = 0,
  last = 0,
  timer = 0,
  published = 0,
  running = false;
function send(kind: string, summary = false) {
  const info = sim.inspect();
  postMessage({
    v: 2,
    id: ++seq,
    session,
    kind,
    info,
    ...(summary ? { result: sim.result() } : {}),
  });
  published = performance.now();
}
function fail(error: unknown) {
  running = false;
  postMessage({
    v: 2,
    id: ++seq,
    session,
    kind: "error",
    error: String(error),
  });
}
function tick(step = false) {
  try {
    const info = sim.batch(step ? 1 : 2048);
    if (info.reason || step) {
      running = false;
      send(info.reason ?? "paused", true);
      return;
    }
    if (performance.now() - published >= 80) send("progress");
    timer = self.setTimeout(() => tick(), 0);
  } catch (e) {
    fail(e);
  }
}
self.onmessage = ({ data: c }: { data: Control }) => {
  try {
    if (
      c.v !== 2 ||
      !c.session ||
      (session && session !== c.session) ||
      !Number.isSafeInteger(c.id) ||
      c.id <= last
    )
      return;
    last = c.id;
    if (c.kind === "init" && !session) {
      session = c.session;
      sim = new Distributed(c.input);
      send("ready");
      return;
    }
    if (!sim || sim.inspect().reason) return;
    if (c.kind === "resume" && !running) {
      running = true;
      send("running");
      tick();
    }
    if (c.kind === "step" && !running) tick(true);
    if (c.kind === "pause" || c.kind === "cancel") {
      clearTimeout(timer);
      running = false;
      if (c.kind === "cancel") sim.cancel();
      send(c.kind === "cancel" ? "cancelled" : "paused", true);
    }
  } catch (e) {
    fail(e);
  }
};
