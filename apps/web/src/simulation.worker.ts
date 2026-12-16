import { Simulation } from "@archflow/simulation-engine";
import { parseManifest } from "@archflow/contracts";
import { command, type Action, type Packet, type Sample } from "./protocol";
import type { SimulationEvent } from "@archflow/contracts";
let sim: Simulation,
  session = "",
  seq = 0,
  last = 0,
  pace = 0,
  active = false,
  timer: number | undefined,
  cpu = 0,
  published = 0;
let events: SimulationEvent[] = [],
  samples: Sample[] = [];
function sample() {
  const { nowMs, global: g } = sim.inspect();
  samples.push({
    ms: nowMs,
    generated: g.generated,
    completed: g.completed,
    dropped: g.dropped,
  });
  events.push(...sim.observations());
  if (samples.length > 128) samples.shift();
  events = events.slice(-64);
}
function emit(kind: Packet["kind"], summary = false, traces = false) {
  const packet: Packet = {
    v: 1,
    session,
    id: ++seq,
    kind,
    info: sim.inspect(),
    gauges: sim.occupancy(),
    events,
    samples,
    cpu,
  };
  if (summary) packet.result = sim.result();
  if (traces) packet.traces = sim.traces();
  postMessage(packet);
  events = [];
  samples = [];
  published = performance.now();
}
function halt() {
  active = false;
  clearTimeout(timer);
}
function end() {
  if (!sim.inspect().reason) return false;
  halt();
  emit(
    sim.state as "completed" | "cancelled" | "limited" | "invalid",
    true,
    true,
  );
  return true;
}
function advance(step = false) {
  const start = performance.now();
  for (let i = 0; i < (pace || step ? 1 : 8); i++) {
    const before = sim.inspect().processed;
    const state = sim.batch(pace || step ? 1 : 512);
    if (state.processed > before) sample();
    if (state.reason) break;
  }
  cpu += performance.now() - start;
}
function tick() {
  if (!active) return;
  try {
    advance();
    if (end()) return;
    if (visibilityDue()) emit("progress");
    timer = self.setTimeout(tick, pace);
  } catch (e) {
    fail(e);
  }
}
function visibilityDue() {
  return performance.now() - published >= 65;
}
function fail(e: unknown) {
  halt();
  postMessage({ v: 1, id: ++seq, kind: "error", session, error: String(e) });
}
function control(kind: Action) {
  switch (kind) {
    case "run":
    case "resume":
      if (active || sim.inspect().reason) return;
      sim.resume();
      active = true;
      emit("resumed");
      tick();
      break;
    case "pause":
      halt();
      sim.pause();
      emit("paused", true, true);
      break;
    case "step":
      if (active || sim.inspect().reason) return;
      sim.resume();
      advance(true);
      if (!end()) {
        sim.pause();
        emit("stepped", true, true);
      }
      break;
    case "cancel":
      halt();
      sim.cancel();
      end();
      break;
    case "inspect":
      emit("progress");
      break;
    case "traces":
      emit("traces", false, true);
      break;
    case "summary":
      emit("summary", true);
      break;
    case "reset":
      halt();
      sim.reset();
      cpu = 0;
      events = [];
      samples = [];
      emit("ready");
      break;
    case "dispose":
      halt();
      self.close();
      break;
  }
}
self.onmessage = ({ data }) => {
  try {
    const c = command.parse(data);
    if ((session && session !== c.session) || c.id <= last) return;
    last = c.id;
    if (c.kind === "init") {
      halt();
      session = c.session;
      sim = new Simulation(parseManifest(c.json ?? ""), c.limit, c.offset);
      emit("ready");
      return;
    }
    if (!sim) throw Error("Initialize the Worker first.");
    pace = c.pace ?? pace;
    control(c.kind);
  } catch (e) {
    fail(e);
  }
};
