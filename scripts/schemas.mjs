import { readFile, writeFile, mkdir } from "node:fs/promises";
import { schemas, jsonSchema } from "@archflow/contracts";

const verify = process.argv.includes("--check");
if (!verify) await mkdir("schemas", { recursive: true });
for (const name of Object.keys(schemas)) {
  const path = "schemas/" + name + ".schema.json";
  const body = JSON.stringify(jsonSchema(name), null, 2) + "\n";
  if (verify) {
    if ((await readFile(path, "utf8")) !== body)
      throw new Error(path + " differs. Run pnpm schemas.");
  } else await writeFile(path, body);
  console.log(path);
}
