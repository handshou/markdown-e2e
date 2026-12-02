import type { ProjectSecrets } from "@markdown-e2e/credentials";
import type { SavedStepEntry, ScriptAction, SpecStep } from "@markdown-e2e/spec-format";
import type { Page } from "playwright";
import type { SavedElementChange, StepFailure } from "./run-report.ts";

export type StepRunContext = {
  page: Page;
  projectDirectory: string;
  baseUrl: string;
  elementTimeoutMs: number;
  secrets: ProjectSecrets;
  secretDescriptions: Readonly<Record<string, string>>;
};

export type DiscoveredStepOutcome =
  | { discovered: true; entry: SavedStepEntry; notes: string[] }
  | { discovered: false; failure: StepFailure };

export type RefoundActionElementOutcome =
  | { refound: true; action: ScriptAction; change: Omit<SavedElementChange, "actionNumber"> }
  | { refound: false; reason: string };

export type StepInterpreter = {
  discoverStep: (context: StepRunContext, step: SpecStep) => Promise<DiscoveredStepOutcome>;
  refindSavedActionElement: (
    context: StepRunContext,
    step: SpecStep,
    entry: SavedStepEntry,
    actionIndex: number,
  ) => Promise<RefoundActionElementOutcome>;
};
