import type { FlowSpecStep } from "./flow-spec-outline.ts";

export type WorkflowStepNode = {
  key: string;
  depth: number;
  step: FlowSpecStep;
  flows: string[];
  flowsThatEndHere: string[];
  children: WorkflowStepNode[];
};

export type WorkflowStepSegment = { nodes: WorkflowStepNode[]; children: WorkflowStepSegment[] };

function hashText(text: string): string {
  let hash = 5381;
  for (const character of text) hash = (hash * 33 + character.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

function buildWorkflowStepNodeKey(depth: number, flows: string[]): string {
  return `workflow-step-${depth}-${hashText(flows.toSorted().join("+"))}`;
}

export function buildWorkflowStepTree(
  stepsOfEachFlow: Map<string, FlowSpecStep[]>,
): WorkflowStepNode[] {
  const growFrom = (flows: string[], depth: number): WorkflowStepNode[] => {
    const flowsOfEachStepText = new Map<string, string[]>();
    for (const flow of flows) {
      const step = stepsOfEachFlow.get(flow)?.[depth];
      if (!step) continue;
      flowsOfEachStepText.set(step.text, [...(flowsOfEachStepText.get(step.text) ?? []), flow]);
    }
    return [...flowsOfEachStepText.values()].flatMap((flowsWithThisStep) => {
      const step = stepsOfEachFlow.get(flowsWithThisStep[0] ?? "")?.[depth];
      if (!step) return [];
      return [
        {
          key: buildWorkflowStepNodeKey(depth, flowsWithThisStep),
          depth,
          step,
          flows: flowsWithThisStep,
          flowsThatEndHere: flowsWithThisStep.filter(
            (flow) => stepsOfEachFlow.get(flow)?.length === depth + 1,
          ),
          children: growFrom(flowsWithThisStep, depth + 1),
        },
      ];
    });
  };
  return growFrom([...stepsOfEachFlow.keys()], 0);
}

export function listWorkflowStepNodesOfFlow(
  roots: WorkflowStepNode[],
  flow: string,
): WorkflowStepNode[] {
  const nodes: WorkflowStepNode[] = [];
  let candidates = roots;
  for (;;) {
    const node = candidates.find((candidate) => candidate.flows.includes(flow));
    if (!node) return nodes;
    nodes.push(node);
    candidates = node.children;
  }
}

export function joinWorkflowStepNodesIntoSegment(firstNode: WorkflowStepNode): WorkflowStepSegment {
  const nodes = [firstNode];
  let last = firstNode;
  while (last.children.length === 1 && last.flowsThatEndHere.length === 0 && last.children[0]) {
    last = last.children[0];
    nodes.push(last);
  }
  return { nodes, children: last.children.map(joinWorkflowStepNodesIntoSegment) };
}
