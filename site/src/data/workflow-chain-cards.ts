import type { FlowSpecStep } from "./flow-spec-outline.ts";
import type { LatestFlowResult } from "./latest-flow-results.ts";
import {
  formatStageLetter,
  readStepsOfWorkflowFlows,
  type ModuleWorkflow,
} from "./module-workflows.ts";
import { FLOW_RESULT_STATUS_LABELS, type StepPicture } from "./session-flow-results.ts";
import {
  buildWorkflowStepTree,
  joinWorkflowStepNodesIntoSegment,
  listWorkflowStepNodesOfFlow,
  type WorkflowStepNode,
  type WorkflowStepSegment,
} from "./workflow-step-tree.ts";

export type WorkflowChainScale = "all-flows" | "one-flow";

export type WorkflowFlowResultInApp = {
  app: string;
  href: string;
  status: string | undefined;
  statusLabel: string | undefined;
  findings: { number: string; href: string }[];
};

export type WorkflowFlowSummary = {
  letter: string;
  label: string;
  href: string;
  results: WorkflowFlowResultInApp[];
};

export type WorkflowChainPicture = {
  transitionName: string;
  path: string | undefined;
  largePicturePath: string | undefined;
  width: number;
  height: number;
  stopSignTitle: string | undefined;
};

export type WorkflowChainCard = {
  signIn:
    | (WorkflowFlowSummary & { transitionName: string; stepText: string; pillLabel: string })
    | undefined;
  flowThatEndsHere: WorkflowFlowSummary | undefined;
  stepNumber: number | undefined;
  stepText: string | undefined;
  startSecondInVideo: number | undefined;
  expectations: string[];
  furtherStepCount: number;
  picture: WorkflowChainPicture | undefined;
  children: WorkflowChainCard[];
};

const SHAPE_OF_STEP_PICTURE_OF_NEW_RECORDINGS = { width: 640, height: 400 };

function showStepPictureOrSpaceOfSameShape(
  picture: StepPicture | undefined,
  latest: LatestFlowResult | undefined,
): Pick<WorkflowChainPicture, "path" | "largePicturePath" | "width" | "height"> {
  if (picture) return picture;
  const shape =
    Object.values(latest?.stepPictures ?? {})[0] ?? SHAPE_OF_STEP_PICTURE_OF_NEW_RECORDINGS;
  return { path: undefined, largePicturePath: undefined, width: shape.width, height: shape.height };
}

type ReadStepsOfFlow = (flowId: string) => FlowSpecStep[] | undefined;

function summarizeWorkflowFlow(
  workflow: ModuleWorkflow,
  flow: string,
  appToOpen: string,
  readSteps: ReadStepsOfFlow,
  latestResults: Map<string, LatestFlowResult>,
): WorkflowFlowSummary {
  const stageIndex = workflow.stages.findIndex((stage) => stage.flow === flow);
  return {
    letter: formatStageLetter(stageIndex),
    label: workflow.stages[stageIndex]?.label ?? flow,
    href: `/flows/${appToOpen}/${flow}/`,
    results: workflow.apps
      .filter((app) => readSteps(`${app}/${flow}`))
      .map((app) => {
        const latest = latestResults.get(`${app}/${flow}`);
        return {
          app,
          href: `/flows/${app}/${flow}/`,
          status: latest?.status,
          statusLabel: latest && FLOW_RESULT_STATUS_LABELS[latest.status],
          findings: (latest?.findings ?? []).map((findingName) => ({
            number: findingName.split("-")[0] ?? findingName,
            href: `/sessions/${latest?.sessionId}/findings/${findingName}/`,
          })),
        };
      }),
  };
}

export function buildWorkflowChainCardsOfAllFlows(
  workflow: ModuleWorkflow,
  readSteps: ReadStepsOfFlow,
  latestResults: Map<string, LatestFlowResult>,
): WorkflowChainCard[] {
  const pictureApp = workflow.apps[0] ?? "";
  const signInFlow = workflow.signInFlowThatFirstStepOfOtherFlowsRepeats;
  const summarizeFlow = (flow: string) =>
    summarizeWorkflowFlow(workflow, flow, pictureApp, readSteps, latestResults);

  const findPicture = (node: WorkflowStepNode, flows: string[]) =>
    showStepPictureOrSpaceOfSameShape(
      flows
        .map((flow) => latestResults.get(`${pictureApp}/${flow}`)?.stepPictures[node.step.number])
        .find((picture) => picture !== undefined),
      latestResults.get(`${pictureApp}/${flows[0]}`),
    );

  const buildCard = (segment: WorkflowStepSegment, isFirstSegment: boolean): WorkflowChainCard => {
    const signInNode = isFirstSegment && signInFlow ? segment.nodes[0] : undefined;
    const nodes = signInNode ? segment.nodes.slice(1) : segment.nodes;
    const lastNode = segment.nodes.at(-1);
    const flowThatEndsHere = lastNode?.flowsThatEndHere[0];
    const children = segment.children.map((child) => buildCard(child, false));
    const signIn =
      signInNode && signInFlow
        ? {
            ...summarizeFlow(signInFlow),
            transitionName: signInNode.key,
            stepText: signInNode.step.text,
            pillLabel: summarizeFlow(signInFlow).letter,
          }
        : undefined;

    if (flowThatEndsHere && lastNode) {
      const latest = latestResults.get(`${pictureApp}/${flowThatEndsHere}`);
      const firstNodeOfBranch = nodes[0] ?? lastNode;
      return {
        signIn,
        flowThatEndsHere: summarizeFlow(flowThatEndsHere),
        stepNumber: undefined,
        stepText: undefined,
        startSecondInVideo: undefined,
        expectations: [],
        furtherStepCount: 0,
        picture: {
          transitionName: firstNodeOfBranch.key,
          ...findPicture(firstNodeOfBranch, [flowThatEndsHere]),
          stopSignTitle: latest?.recordingStoppedEarly
            ? `The recording stopped early. ${latest.recordingResult}`
            : undefined,
        },
        children,
      };
    }

    const shownNode = nodes[0];
    return {
      signIn,
      flowThatEndsHere: undefined,
      stepNumber: undefined,
      stepText: shownNode?.step.text,
      startSecondInVideo: undefined,
      expectations: [],
      furtherStepCount: Math.max(nodes.length - 1, 0),
      picture: shownNode && {
        transitionName: shownNode.key,
        ...findPicture(shownNode, shownNode.flows),
        stopSignTitle: undefined,
      },
      children,
    };
  };

  const stepsOfEachFlow = readStepsOfWorkflowFlows(workflow, pictureApp, undefined, readSteps);
  return buildWorkflowStepTree(stepsOfEachFlow).map((root) =>
    buildCard(joinWorkflowStepNodesIntoSegment(root), true),
  );
}

export function buildWorkflowChainCardsOfOneFlow(
  workflow: ModuleWorkflow,
  app: string,
  flow: string,
  readSteps: ReadStepsOfFlow,
  latestResults: Map<string, LatestFlowResult>,
): WorkflowChainCard[] {
  const signInFlow = workflow.signInFlowThatFirstStepOfOtherFlowsRepeats;
  const nodes = listWorkflowStepNodesOfFlow(
    buildWorkflowStepTree(readStepsOfWorkflowFlows(workflow, app, flow, readSteps)),
    flow,
  );
  const signInNode = signInFlow && signInFlow !== flow ? nodes[0] : undefined;
  const stepNodes = signInNode ? nodes.slice(1) : nodes;
  const stepsOfThisFlow = readSteps(`${app}/${flow}`) ?? [];
  const latest = latestResults.get(`${app}/${flow}`);
  const stepPictures = latest?.stepPictures ?? {};
  const stepOfNode = (node: WorkflowStepNode) => stepsOfThisFlow[node.depth] ?? node.step;
  const firstStepWithoutPicture = stepNodes
    .map(stepOfNode)
    .find((step) => !stepPictures[step.number])?.number;

  return stepNodes.map((node, index) => {
    const step = stepOfNode(node);
    const recordingStoppedHere =
      latest?.recordingStoppedEarly === true && step.number === firstStepWithoutPicture;
    return {
      signIn:
        index === 0 && signInNode && signInFlow
          ? {
              ...summarizeWorkflowFlow(workflow, signInFlow, app, readSteps, latestResults),
              transitionName: signInNode.key,
              stepText: signInNode.step.text,
              pillLabel: String(signInNode.step.number),
            }
          : undefined,
      flowThatEndsHere: undefined,
      stepNumber: step.number,
      stepText: step.text,
      startSecondInVideo: latest?.stepStartSeconds[step.number],
      expectations: step.expectations,
      furtherStepCount: 0,
      picture: {
        transitionName: node.key,
        ...showStepPictureOrSpaceOfSameShape(stepPictures[step.number], latest),
        stopSignTitle: recordingStoppedHere
          ? `The recording stopped here. ${latest.recordingResult}`
          : undefined,
      },
      children: [],
    };
  });
}
