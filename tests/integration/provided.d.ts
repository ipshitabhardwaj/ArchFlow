import "vitest";

declare module "vitest" {
  export interface ProvidedContext {
    stack: { api: string; secret: string; db: string };
  }
}
