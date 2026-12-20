import { describe, expect, test } from "vitest";
import { configProblems } from "../services/collab/src/config.js";

const prod = {
  ARCHFLOW_ENV: "production",
  ARCHFLOW_INTERNAL_SECRET: "x7Qm2vL9pR4tZ8wK1cB6nY3dF5hJ0sAe",
  ARCHFLOW_CORS_ORIGINS: "https://studio.example.org",
};

describe("collab service configuration guard", () => {
  test("development defaults need only a secret", () => {
    expect(
      configProblems({ ARCHFLOW_INTERNAL_SECRET: "a".repeat(24) }),
    ).toEqual([]);
    expect(configProblems({})).toHaveLength(1);
  });
  test("a complete production configuration passes", () => {
    expect(configProblems(prod)).toEqual([]);
  });
  test.each([
    [
      { ARCHFLOW_INTERNAL_SECRET: "change-me-change-me-change-me-change-me" },
      /random/,
    ],
    [{ ARCHFLOW_INTERNAL_SECRET: "short" }, /at least/],
    [{ ARCHFLOW_CORS_ORIGINS: "http://studio.example.org" }, /https/],
    [{ ARCHFLOW_CORS_ORIGINS: "" }, /https/],
    [{ ARCHFLOW_CORS_ORIGINS: "*" }, /\*/],
    [{ COLLAB_HOST: "0.0.0.0" }, /TRUST_PROXY/],
  ])("production refuses %j", (override, message) => {
    expect(configProblems({ ...prod, ...override }).join(";")).toMatch(message);
  });
});
