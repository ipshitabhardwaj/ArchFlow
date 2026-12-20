// Fails a mutation run with the evidence needed to tell a real undetected
// mutant from an environmental failure (timeout, crash, malformed output).
export function requireCompletedRun(child, label) {
  const problems = [];
  if (child.error)
    problems.push(`spawn error: ${child.error.code ?? child.error.message}`);
  if (child.signal) problems.push(`terminated by signal ${child.signal}`);
  if (child.status === null) problems.push("no exit status (timeout or kill)");
  if (!String(child.stderr ?? "").includes("mutation-applied"))
    problems.push("mutation was not applied in the child process");
  let parsed;
  try {
    parsed = JSON.parse(child.stdout);
  } catch {
    problems.push("child stdout was not valid JSON");
  }
  if (problems.length)
    throw new Error(
      `Mutation harness could not evaluate: ${label}\n- ${problems.join("\n- ")}\n` +
        `stdout head: ${String(child.stdout ?? "").slice(0, 300)}\n` +
        `stderr tail: ${String(child.stderr ?? "").slice(-600)}`,
    );
  return parsed;
}
