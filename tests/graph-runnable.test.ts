import { describe, expect, test } from "vitest";
import { component, parseGraph, scenario } from "@archflow/contracts";

// Regression for the browser-suite failure where Step stayed disabled: components added to the shared graph but never
// connected make it invalid, and the studio (correctly) disables Run and Step while showing the validator's reason.
describe("runnability of a shared architecture", () => {
  const link = (from: string, to: string, port: string) =>
    ({ from, to, port, input: "call", delay: 0, weight: 1 }) as never;
  const withTestComponents = () => {
    const g = structuredClone(scenario(1));
    g.nodes.push(component("cache", "cache1"), component("bucket", "bucket1"));
    return g;
  };
  test("the example graph is runnable", () => {
    expect(() => parseGraph(scenario(1))).not.toThrow();
  });
  test("an unconnected component makes the graph unrunnable, with the reason the UI shows", () => {
    expect(() => parseGraph(withTestComponents())).toThrow(
      /Unreachable cache1/,
    );
  });
  test("a partly connected component is still unrunnable and names what is missing", () => {
    const g = withTestComponents();
    g.edges.push(link("east", "bucket1", "next"));
    expect(() => parseGraph(g)).toThrow(/bucket1 needs 1–1 next links/);
    g.edges.push(link("bucket1", "cache1", "next"));
    expect(() => parseGraph(g)).toThrow(/cache1 needs 1–1 origin links/);
  });
  test("a fully connected chain is runnable", () => {
    const g = withTestComponents();
    g.edges.push(
      link("east", "bucket1", "next"),
      link("bucket1", "cache1", "next"),
      link("cache1", "west", "origin"),
    );
    expect(() => parseGraph(g)).not.toThrow();
  });
  test("removing the unconnected components restores the original runnable graph", () => {
    const g = withTestComponents();
    g.nodes = g.nodes.filter((n) => n.id !== "cache1" && n.id !== "bucket1");
    expect(() => parseGraph(g)).not.toThrow();
    expect(JSON.stringify(g)).toBe(JSON.stringify(scenario(1)));
  });
});
