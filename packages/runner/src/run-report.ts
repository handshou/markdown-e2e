import type { ElementLocator, StepHash } from "@markdown-e2e/spec-format";
import type { PageCondition } from "./page-condition.ts";
import { describeElementLocator } from "./playwright-element-locator.ts";

export const RUN_REPORT_SCHEMA_VERSION = 1;

export const EXIT_CODE_ALL_PASSED = 0;
export const EXIT_CODE_STEP_FAILED = 1;
export const EXIT_CODE_USAGE_OR_CONFIG = 2;
export const EXIT_CODE_ENVIRONMENT = 3;

export type StepStatus = "passed" | "discovered" | "passed-with-changes" | "failed" | "not-run";

export type StepFailureKind =
  | "expectation-not-met"
  | "saved-element-missing"
  | "action-failed"
  | "no-saved-entry"
  | "could-not-interpret"
  | "saved-check-does-not-match-expectation"
  | "saved-upload-file-not-named-by-step";

export type StepFailure = {
  kind: StepFailureKind;
  message: string;
  pageCondition?: PageCondition;
};

export type SavedElementChange = {
  actionNumber: number;
  foundBy: "quoted-text" | "llm";
  oldLocator: ElementLocator;
  newLocator: ElementLocator;
};

export type StepReport = {
  number: number;
  text: string;
  stepHash: StepHash;
  status: StepStatus;
  durationMs: number;
  llmCalls: number;
  failure?: StepFailure;
  changes?: SavedElementChange[];
  notes?: string[];
};

export type PrerequisiteStatus = "met" | "fixed" | "not-met" | "not-checked";

export type PrerequisiteReport = {
  id: string;
  sentence: string;
  neededFromStep: number;
  status: PrerequisiteStatus;
  fixAvailable: boolean;
  durationMs: number;
  detail?: string;
};

export type SpecStatus = "passed" | "failed" | "environment-error";

export type SpecReport = {
  specPath: string;
  title: string;
  app: string;
  status: SpecStatus;
  durationMs: number;
  llmCalls: number;
  llmCostUsd: number;
  scriptFileWritten: boolean;
  environmentError?: string;
  prerequisites: PrerequisiteReport[];
  steps: StepReport[];
};

export type RunOptionsReport = {
  environment: string;
  noLlm: boolean;
  headed: boolean;
  strict: boolean;
  fixPrerequisites: boolean;
  provider: string;
  finder: string;
  model: string | null;
};

export type RunReport = {
  schemaVersion: typeof RUN_REPORT_SCHEMA_VERSION;
  startedAt: string;
  durationMs: number;
  options: RunOptionsReport;
  exitCode: number;
  summary: {
    specs: number;
    specsPassed: number;
    specsFailed: number;
    specsWithEnvironmentError: number;
    stepsByStatus: Record<StepStatus, number>;
    llmCalls: number;
    llmCostUsd: number;
    llmModels: string[];
  };
  specs: SpecReport[];
};

export function decideRunExitCode(specs: readonly SpecReport[], strict: boolean): number {
  if (specs.some((spec) => spec.status === "environment-error")) return EXIT_CODE_ENVIRONMENT;
  if (specs.some((spec) => spec.status === "failed")) return EXIT_CODE_STEP_FAILED;
  const changedOrDiscovered = specs.some((spec) =>
    spec.steps.some(
      (step) => step.status === "discovered" || step.status === "passed-with-changes",
    ),
  );
  return strict && changedOrDiscovered ? EXIT_CODE_STEP_FAILED : EXIT_CODE_ALL_PASSED;
}

export function buildRunReport(input: {
  startedAt: Date;
  durationMs: number;
  options: RunOptionsReport;
  llmModels: string[];
  specs: SpecReport[];
}): RunReport {
  const stepsByStatus: Record<StepStatus, number> = {
    passed: 0,
    discovered: 0,
    "passed-with-changes": 0,
    failed: 0,
    "not-run": 0,
  };
  for (const spec of input.specs) for (const step of spec.steps) stepsByStatus[step.status] += 1;
  return {
    schemaVersion: RUN_REPORT_SCHEMA_VERSION,
    startedAt: input.startedAt.toISOString(),
    durationMs: input.durationMs,
    options: input.options,
    exitCode: decideRunExitCode(input.specs, input.options.strict),
    summary: {
      specs: input.specs.length,
      specsPassed: input.specs.filter((spec) => spec.status === "passed").length,
      specsFailed: input.specs.filter((spec) => spec.status === "failed").length,
      specsWithEnvironmentError: input.specs.filter((spec) => spec.status === "environment-error")
        .length,
      stepsByStatus,
      llmCalls: input.specs.reduce((sum, spec) => sum + spec.llmCalls, 0),
      llmCostUsd: input.specs.reduce((sum, spec) => sum + spec.llmCostUsd, 0),
      llmModels: input.llmModels,
    },
    specs: input.specs,
  };
}

const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  passed: "passed",
  discovered: "discovered",
  "passed-with-changes": "passed with changes",
  failed: "FAILED",
  "not-run": "not run",
};

const STEP_FAILURE_KIND_LABEL: Record<StepFailureKind, string> = {
  "expectation-not-met": "expectation not met",
  "saved-element-missing": "saved element missing",
  "action-failed": "action failed",
  "no-saved-entry": "no saved script entry",
  "could-not-interpret": "step could not be interpreted",
  "saved-check-does-not-match-expectation": "saved check does not match the expectation",
  "saved-upload-file-not-named-by-step": "saved upload file is not named by the step",
};

const PREREQUISITE_STATUS_LABEL: Record<PrerequisiteStatus, string> = {
  met: "met",
  fixed: "fixed",
  "not-met": "NOT MET",
  "not-checked": "not checked",
};

function formatSeconds(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)} s`;
}

function formatLlmCalls(llmCalls: number): string {
  return `${llmCalls} LLM ${llmCalls === 1 ? "call" : "calls"}`;
}

export function formatRunReportForPeople(report: RunReport): string {
  const lines: string[] = [];
  for (const spec of report.specs) {
    lines.push("", `${spec.title}  (${spec.specPath})`);
    if (spec.environmentError) lines.push(`  ENVIRONMENT ERROR: ${spec.environmentError}`);
    if (spec.prerequisites.length > 0) lines.push("  Prerequisites:");
    for (const prerequisite of spec.prerequisites) {
      lines.push(
        `    ${PREREQUISITE_STATUS_LABEL[prerequisite.status].padEnd(11)} ${prerequisite.sentence} \`${prerequisite.id}\` (needed from step ${prerequisite.neededFromStep})`,
      );
      if (prerequisite.detail) lines.push(`      ${prerequisite.detail}`);
    }
    if (spec.prerequisites.length > 0) lines.push("  Steps:");
    for (const step of spec.steps) {
      lines.push(
        `  ${String(step.number).padStart(2)}. ${STEP_STATUS_LABEL[step.status].padEnd(19)} ${step.text}  [${formatSeconds(step.durationMs)}, ${formatLlmCalls(step.llmCalls)}]`,
      );
      if (step.failure) {
        lines.push(`      ${STEP_FAILURE_KIND_LABEL[step.failure.kind]}: ${step.failure.message}`);
      }
      for (const change of step.changes ?? []) {
        lines.push(
          `      action ${change.actionNumber} element re-found by ${change.foundBy === "llm" ? "the LLM" : "quoted text"}:`,
          `        old: ${describeElementLocator(change.oldLocator)}`,
          `        new: ${describeElementLocator(change.newLocator)}`,
        );
      }
      for (const note of step.notes ?? []) lines.push(`      note: ${note}`);
    }
    lines.push(
      `  ${spec.status === "passed" ? "PASSED" : spec.status === "failed" ? "FAILED" : "ENVIRONMENT ERROR"} in ${formatSeconds(spec.durationMs)}, ${formatLlmCalls(spec.llmCalls)}${spec.scriptFileWritten ? ", script file updated" : ""}`,
    );
  }
  const { summary } = report;
  const stepCounts = (Object.keys(summary.stepsByStatus) as StepStatus[])
    .filter((status) => summary.stepsByStatus[status] > 0)
    .map((status) => `${summary.stepsByStatus[status]} ${STEP_STATUS_LABEL[status].toLowerCase()}`)
    .join(", ");
  lines.push(
    "",
    `Specs: ${summary.specsPassed} passed, ${summary.specsFailed} failed, ${summary.specsWithEnvironmentError} environment error  |  Steps: ${stepCounts || "none"}`,
    `Time: ${formatSeconds(report.durationMs)}  |  ${formatLlmCalls(summary.llmCalls)}${summary.llmCostUsd > 0 ? ` ($${summary.llmCostUsd.toFixed(2)} at list price, ${summary.llmModels.join(", ")})` : ""}  |  exit code ${report.exitCode}`,
  );
  return lines.join("\n");
}
