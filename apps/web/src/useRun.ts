import { useEffect, useRef, useState } from "react";
import {
  idle,
  receive,
  transition,
  type Command,
  type Action,
  type RunData,
} from "./protocol";
import { validate, type Document } from "./editor";
export function useRun() {
  const [run, set] = useState<RunData>(idle);
  const [pace, setPace] = useState(0);
  const [pending, busy] = useState(false);
  const connection = useRef<{
    worker: Worker;
    session: string;
    sent: number;
  } | null>(null);
  const watchdog = useRef<number | undefined>(undefined);
  function stop() {
    clearTimeout(watchdog.current);
    connection.current?.worker.terminate();
    connection.current = null;
  }
  useEffect(() => stop, []);
  function fail(error: string) {
    stop();
    busy(false);
    set((r) => ({ ...r, phase: "failure", error }));
  }
  function send(kind: Action, extra: Partial<Command> = {}) {
    const channel = connection.current;
    if (!channel) return;
    busy(true);
    channel.worker.postMessage({
      v: 1,
      id: ++channel.sent,
      session: channel.session,
      kind,
      pace,
      ...extra,
    } satisfies Command);
    clearTimeout(watchdog.current);
    watchdog.current = window.setTimeout(
      () => fail("Worker timed out. Reset to restart."),
      15000,
    );
  }
  function reset() {
    stop();
    busy(false);
    set(idle);
  }
  function start(d: Document, action: "run" | "step") {
    if (pending || connection.current) return;
    stop();
    set({ ...idle, phase: "validating" });
    const { snapshot, issues } = validate(d);
    if (!snapshot) {
      set({
        ...idle,
        phase: "invalid",
        error: issues[0]?.text ?? "Invalid experiment",
      });
      return;
    }
    const session = crypto.randomUUID(),
      start = performance.now();
    const offset =
      d.traceStart === "measurement" ? snapshot.workload.warmupMs : 0;
    set({
      ...idle,
      phase: "initializing",
      manifest: snapshot,
      offset,
      limit: d.traceLimit,
      names: Object.fromEntries(d.layout.map((n) => [n.id, n.name])),
    });
    try {
      const worker = new Worker(
        new URL("./simulation.worker.ts", import.meta.url),
        { type: "module" },
      );
      connection.current = { worker, session, sent: 0 };
      let last = 0;
      worker.onerror = (e) => {
        if (connection.current?.worker === worker)
          fail(e.message || "Worker could not start. Reset and retry.");
      };
      worker.onmessageerror = () => {
        if (connection.current?.worker === worker)
          fail("Worker response could not be read.");
      };
      worker.onmessage = ({ data }) => {
        if (connection.current?.worker !== worker) return;
        try {
          if (data?.session === session && data.kind === "error")
            throw Error(String(data.error));
          const packet = receive(data, session, last);
          if (!packet) return;
          last = packet.id;
          const wall = performance.now() - start;
          set((old) => transition(old, packet, wall));
          if (packet.kind === "ready") {
            send(action);
            return;
          }
          if (packet.kind !== "progress") {
            clearTimeout(watchdog.current);
            busy(false);
          }
          if (packet.info.reason) stop();
        } catch (e) {
          fail(String(e));
        }
      };
      send("init", {
        json: JSON.stringify(snapshot),
        limit: d.traceLimit,
        offset,
      });
    } catch (e) {
      fail(String(e));
    }
  }
  const live = [
    "validating",
    "initializing",
    "ready",
    "running",
    "paused",
  ].includes(run.phase);
  return { run, live, pace, setPace, pending, send, reset, start };
}
