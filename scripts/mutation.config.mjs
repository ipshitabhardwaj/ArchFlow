// Mutants exist only in the isolated Vitest transform, never on disk.
const [mod, from, to] = JSON.parse(process.env.ARCHFLOW_MUTANT);
export default {
  plugins: [
    {
      name: "audit-mutant",
      enforce: "pre",
      transform(code, id) {
        if (
          !id
            .replaceAll("\\", "/")
            .endsWith("/packages/simulation-engine/src/" + mod + ".ts")
        )
          return;
        if (code.split(from).length !== 2)
          throw Error("Mutation anchor missing or ambiguous");
        console.error("mutation-applied");
        return code.replace(from, to);
      },
    },
  ],
};
