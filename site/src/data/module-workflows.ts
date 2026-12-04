import type { FlowSpecStep } from "./flow-spec-outline.ts";

import { FLOW_SITE_SETTINGS, type ModuleWorkflow } from "./flow-site-settings.ts";

export type { ModuleWorkflow, ModuleWorkflowStage } from "./flow-site-settings.ts";

export const MODULE_WORKFLOWS: ModuleWorkflow[] = FLOW_SITE_SETTINGS.workflows;

const STAGE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function formatStageLetter(stageIndex: number): string {
  return STAGE_LETTERS[stageIndex] ?? String(stageIndex + 1);
}

export type WorkflowFlowPosition = {
  workflow: ModuleWorkflow;
  app: string;
  stageIndex: number;
  previousFlowId: string | undefined;
  nextFlowId: string | undefined;
};

function listWorkflowFlowIdsInReadingOrder(workflow: ModuleWorkflow): string[] {
  return workflow.apps.flatMap((app) => workflow.stages.map((stage) => `${app}/${stage.flow}`));
}

export function listAllWorkflowFlowIds(): Set<string> {
  return new Set(MODULE_WORKFLOWS.flatMap(listWorkflowFlowIdsInReadingOrder));
}

export function findWorkflowFlowPosition(flowId: string): WorkflowFlowPosition | undefined {
  for (const workflow of MODULE_WORKFLOWS) {
    const readingOrder = listWorkflowFlowIdsInReadingOrder(workflow);
    const index = readingOrder.indexOf(flowId);
    if (index === -1) continue;
    return {
      workflow,
      app: workflow.apps[Math.floor(index / workflow.stages.length)] ?? "",
      stageIndex: index % workflow.stages.length,
      previousFlowId: readingOrder[index - 1],
      nextFlowId: readingOrder[index + 1],
    };
  }
  return undefined;
}

export function readStepsOfWorkflowFlows(
  workflow: ModuleWorkflow,
  app: string,
  flowToShow: string | undefined,
  readSteps: (flowId: string) => FlowSpecStep[] | undefined,
): Map<string, FlowSpecStep[]> {
  const signInFlow = workflow.signInFlowThatFirstStepOfOtherFlowsRepeats;
  const stepsOfEachFlow = new Map<string, FlowSpecStep[]>();
  for (const stage of workflow.stages) {
    const isSignInFlow = stage.flow === signInFlow;
    if (signInFlow !== undefined && (flowToShow === signInFlow ? !isSignInFlow : isSignInFlow))
      continue;
    const steps = readSteps(`${app}/${stage.flow}`);
    if (steps) stepsOfEachFlow.set(stage.flow, steps);
  }
  return stepsOfEachFlow;
}
