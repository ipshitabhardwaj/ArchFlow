import { decodeSpec, type Trial } from "./model";
import { execute } from "./execute";
self.onmessage = async ({ data }: { data: Trial }) => {
  const { id } = data;
  try {
    const s = decodeSpec(data.spec);
    for (const seed of s.seeds) {
      self.postMessage({
        id,
        rep: await execute(s, seed, seed === s.seeds[0]),
      });
    }
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
