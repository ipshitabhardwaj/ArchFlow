import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import {
  MAX_BYTES,
  parseArchitecture,
  parseManifest,
  parseWorkload,
  type Manifest,
} from "../packages/contracts/src/index.js";

const raw = readFileSync("examples/manifest.json", "utf8");
const fixture = (): Manifest => JSON.parse(raw) as Manifest;
const encode = JSON.stringify;
const { architecture, workload } = fixture();

test("standalone documents and immutable snapshot round-trip", () => {
  const snapshot = parseManifest(raw);
  expect(snapshot.architecture).toEqual(
    parseArchitecture(encode(architecture)),
  );
  expect(snapshot.workload).toEqual(parseWorkload(encode(workload)));
  expect(parseManifest(encode(snapshot))).toEqual(fixture());
  expect(Object.isFrozen(snapshot.architecture.nodes[1])).toBe(true);
  expect(Object.isFrozen(snapshot.architecture.edges)).toBe(true);
  expect(Object.isFrozen(snapshot.limits)).toBe(true);
});

for (const [name, doc] of Object.entries({
  architecture,
  workload,
  manifest: fixture(),
})) {
  test(
    name +
      " draft 2020-12 validates example and rejects extension fields and wrong versions",
    () => {
      const validate = new Ajv2020().compile(
        JSON.parse(readFileSync("schemas/" + name + ".schema.json", "utf8")),
      );
      expect(validate(doc)).toBe(true);
      expect(validate({ ...doc, version: 2 })).toBe(false);
      expect(validate({ ...doc, extra: true })).toBe(false);
    },
  );
}

const invalid: [string, (model: Manifest) => void, RegExp][] = [
  [
    "duplicate ID",
    (m) => m.architecture.nodes.push(m.architecture.nodes[0]!),
    /Duplicate/,
  ],
  ["no client", (m) => m.architecture.nodes.shift(), /one client/],
  [
    "two clients",
    (m) => m.architecture.nodes.push({ kind: "client", id: "second" }),
    /one client/,
  ],
  [
    "bad endpoint",
    (m) => (m.architecture.edges[1]!.to = "missing"),
    /endpoint/,
  ],
  ["incoming client", (m) => (m.architecture.edges[1]!.to = "shop"), /receive/],
  ["branch", (m) => (m.architecture.edges[1]!.from = "shop"), /Branch/],
  ["merge", (m) => (m.architecture.edges[0]!.to = "orders"), /merge/],
  [
    "repeated edge",
    (m) => m.architecture.edges.push(m.architecture.edges[0]!),
    /duplicate edge/,
  ],
  ["isolated sink", (m) => m.architecture.edges.pop(), /Unreachable/],
  [
    "disconnected cycle",
    (m) => (m.architecture.edges[0]!.from = "orders"),
    /cycle/,
  ],
  ["self-loop", (m) => (m.architecture.edges[1]!.from = "orders"), /cycle/],
  ["source mismatch", (m) => (m.workload.source = "orders"), /match client/],
  [
    "empty observation",
    (m) => (m.workload.warmupMs = m.workload.durationMs),
    /Warm-up/,
  ],
  ["excess traffic", (m) => (m.limits.maxEvents = 7199), /budget/],
];
test.each(invalid)("rejects %s", (_, change, reason) => {
  const m = fixture();
  change(m);
  expect(() => parseManifest(encode(m))).toThrow(reason);
});

const validJson = new Ajv2020().compile(
  JSON.parse(readFileSync("schemas/manifest.schema.json", "utf8")),
);
test.each([
  { seed: -1 },
  { seed: 2 ** 32 },
  { seed: 0.1 },
  { version: 0 },
  { semantics: "unsupported" },
  { limits: { maxEvents: 50000001, maxInFlight: 1 } },
  { limits: { maxEvents: 50000, maxInFlight: 0 } },
  ...[
    { arrivals: "burst" },
    { durationMs: 0 },
    { ratePerSecond: "100" },
    { warmupMs: -1 },
    { ratePerSecond: 0 },
  ].map((change) => ({ workload: { ...workload, ...change } })),
  ...[
    { id: "bad id" },
    { workers: 0 },
    { workers: 1.5 },
    { queueCapacity: -1 },
    { kind: "cache" },
    { connections: 1 },
    { service: { kind: "fixed", ms: 0 } },
    { service: { kind: "exponential", meanMs: -3 } },
  ].map((change) => ({
    architecture: {
      ...architecture,
      nodes: [
        architecture.nodes[0],
        { ...architecture.nodes[1], ...change },
        architecture.nodes[2],
      ],
    },
  })),
  {
    architecture: {
      ...architecture,
      edges: [{ ...architecture.edges[0], delayMs: -1 }, architecture.edges[1]],
    },
  },
])("both validators reject invalid shape %#", (change) => {
  const model = { ...fixture(), ...change };
  expect(validJson(model)).toBe(false);
  expect(() => parseManifest(encode(model))).toThrow();
});

test("strict decoding, byte limit, nonfinite numbers and unexpected keys", () => {
  expect(() => parseManifest("{")).toThrow(SyntaxError);
  expect(() => parseManifest("é".repeat(MAX_BYTES / 2 + 1))).toThrow(/KiB/);
  expect(() =>
    parseManifest(raw.replace(/"seed"\s*:\s*42/, '"seed":1e400')),
  ).toThrow();
  expect(() => parseManifest('{"__proto__":{},' + raw.slice(1))).toThrow();
  expect(() =>
    parseWorkload(encode({ ...workload, warmupMs: workload.durationMs })),
  ).toThrow(/Warm-up/);
});

test("zero waiting room, reverse node order, constant traffic and boundary seed", () => {
  const m = fixture();
  m.architecture.nodes.reverse();
  const sql = m.architecture.nodes[0]!;
  if (sql.kind !== "sql") throw new Error("fixture mismatch");
  sql.queueCapacity = 0;
  m.workload.arrivals = "constant";
  m.limits.maxEvents = 7200;
  m.seed = 0;
  expect(parseManifest(encode(m))).toEqual(m);
});
