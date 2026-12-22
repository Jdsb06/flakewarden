// A real process for the pull-the-plug test. It runs a three-step Omega workflow
// with checkpoints in SQLite. Step "b" hangs on the first run so the parent can
// SIGKILL it; with the "resume" argument it finishes.
import { appendFileSync } from "node:fs";
import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
  defineWorkflow, inputStep, outputStep, tool, toolStep,
} from "@future-agi/omega-core";
import { openStore } from "../../src/state/store.ts";
import { checkpointSaver, runDurable } from "../../src/workflow/durable.ts";

const [dbPath, effectsPath, mode] = process.argv.slice(2);
const effect = (name: string) => appendFileSync(effectsPath, `${name}\n`);

const tools = new ToolRegistry();
for (const name of ["a", "b", "c"]) {
  tools.register(tool({
    name,
    description: name,
    inputSchema: {},
    execute: async () => {
      if (name === "b") {
        effect("b-started");
        if (mode !== "resume") await new Promise(() => setInterval(() => {}, 1000));
        effect("b-done");
      } else {
        effect(name);
      }
      return { name };
    },
  }));
}

const workflow = defineWorkflow({
  id: "crash",
  name: "crash",
  steps: [inputStep(), toolStep("a", "a"), toolStep("b", "b"), toolStep("c", "c"), outputStep()],
}).workflow;

const store = openStore(dbPath);
const runner = new AgentWorkflowRunner({
  runtime: new OmegaRuntime({ tools, providers: new ProviderRegistry() }),
  agents: [],
  onEvent: checkpointSaver(store, "crash"),
});
const result = await runDurable({ store, key: "crash", workflow, input: {}, runner });
store.close();
process.exitCode = result.status === "succeeded" ? 0 : 1;
