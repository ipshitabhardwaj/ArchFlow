import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const script = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../backend/scripts/run_test_stack.py",
);

/** Starts one API + PostgreSQL process for the whole integration run and shares its address. */
export default async function setup({ provide }) {
  const python = process.env.ARCHFLOW_PYTHON ?? "python3";
  const child = spawn(python, [script], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PYTHONUNBUFFERED: "1" },
  });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const info = await new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(
      () =>
        reject(
          new Error("API stack did not start in 90 s\n" + stderr.slice(-2000)),
        ),
      90000,
    );
    child.stdout.on("data", (d) => {
      buf += d;
      const line = buf.split("\n").find((l) => l.startsWith("READY "));
      if (line) (clearTimeout(timer), resolve(JSON.parse(line.slice(6))));
    });
    child.on(
      "exit",
      (code) =>
        code !== null &&
        reject(
          new Error(`API stack exited with ${code}\n${stderr.slice(-2000)}`),
        ),
    );
  });
  provide("stack", info);
  return () =>
    new Promise((r) => (child.once("exit", r), child.kill("SIGTERM")));
}
