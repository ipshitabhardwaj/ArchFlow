export type Env = Record<string, string | undefined>;
const PLACEHOLDERS = ["change-me", "changeme", "example", "dev-only", "secret"];

/** Mirrors backend/archflow_api/config.py:assert_safe. Returns the list of problems (empty when safe). */
export function configProblems(env: Env): string[] {
  const out: string[] = [];
  const secret = env["ARCHFLOW_INTERNAL_SECRET"] ?? "";
  const origins = (env["ARCHFLOW_CORS_ORIGINS"] ?? "http://127.0.0.1:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (secret.length < 24)
    out.push("ARCHFLOW_INTERNAL_SECRET must be at least 24 characters");
  if (origins.includes("*"))
    out.push("ARCHFLOW_CORS_ORIGINS must not contain '*'");
  if (env["ARCHFLOW_ENV"] === "production") {
    if (
      secret.length < 32 ||
      PLACEHOLDERS.some((p) => secret.toLowerCase().includes(p))
    )
      out.push(
        "production needs a random ARCHFLOW_INTERNAL_SECRET of at least 32 characters",
      );
    if (
      !env["ARCHFLOW_CORS_ORIGINS"] ||
      origins.some((o) => !o.startsWith("https://"))
    )
      out.push("production needs explicit https ARCHFLOW_CORS_ORIGINS");
    if (
      (env["COLLAB_HOST"] ?? "127.0.0.1") === "0.0.0.0" &&
      !env["ARCHFLOW_TRUST_PROXY"]
    )
      out.push(
        "binding 0.0.0.0 in production requires ARCHFLOW_TRUST_PROXY=1 (a TLS-terminating proxy in front)",
      );
  }
  return out;
}
