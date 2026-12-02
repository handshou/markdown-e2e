import type {
  ElementLocator,
  ScriptAction,
  ScriptCheck,
  SpecStep,
} from "@markdown-e2e/spec-format";
import type { Page } from "playwright";

export type StepPlanRequest = {
  page: Page;
  step: SpecStep;
  actionsAlreadyPerformed: readonly ScriptAction[];
  wanted: "remaining-actions-and-checks" | "checks-only";
  problemsWithPreviousProposal: readonly string[];
  secretDescriptions: Readonly<Record<string, string>>;
  redactSecretValues: (text: string) => string;
};

export type StepPlanProposal = {
  actions: ScriptAction[];
  needsAnotherLook: boolean;
  checks: ScriptCheck[];
};

export type ActionElementRequest = {
  page: Page;
  step: SpecStep;
  actions: readonly ScriptAction[];
  missingActionIndex: number;
  problemsWithPreviousProposal: readonly string[];
  redactSecretValues: (text: string) => string;
};

export type FinderProposal<Proposal> =
  | { usable: true; proposal: Proposal }
  | { usable: false; problems: string[] };

export type ElementFinder = {
  finderName: string;
  proposeStepPlan: (request: StepPlanRequest) => Promise<FinderProposal<StepPlanProposal>>;
  proposeActionElement: (request: ActionElementRequest) => Promise<FinderProposal<ElementLocator>>;
};
