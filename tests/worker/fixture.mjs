import { Simulation } from "@archflow/simulation-engine";
import { parseManifest } from "@archflow/contracts";
let simulation;
globalThis.onmessage = ({ data }) => {
  switch (data.command) {
    case "init":
      simulation = new Simulation(parseManifest(JSON.stringify(data.manifest)));
      break;
    case "batch":
      simulation.batch(4096);
      break;
    case "pause":
      simulation.pause();
      break;
    case "resume":
      simulation.resume();
      break;
    case "cancel":
      simulation.cancel();
      break;
    default:
      throw Error("unknown command");
  }
  const state = simulation.inspect();
  postMessage(state.reason ? simulation.result() : state);
};
