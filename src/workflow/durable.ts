import type { FlakeStore } from "../state/store.ts";
import type { Workflow, AgentWorkflowRunner, WorkflowResult } from "@future-agi/omega-core";

export function checkpointSaver(store: FlakeStore, key: string) {
  return async (event: any) => {
    if (event.kind === "workflow.checkpointed") {
      store.saveCheckpoint(key, event.checkpoint);
    }
  };
}

export async function runDurable({
  store,
  key,
  workflow,
  input,
  runner,
}: {
  store: FlakeStore;
  key: string;
  workflow: Workflow;
  input: unknown;
  runner: AgentWorkflowRunner;
}): Promise<WorkflowResult> {
  const checkpoint = store.loadCheckpoint<any>(key);
  let result: WorkflowResult;
  if (checkpoint) {
    result = await runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint });
  } else {
    result = await runner.run(workflow, { input });
  }
  if (result.status === "succeeded") {
    store.deleteCheckpoint(key);
  }
  return result;
}
