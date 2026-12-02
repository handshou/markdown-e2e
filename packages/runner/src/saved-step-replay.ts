import {
  findExpectationBindingProblems,
  findUploadFileBindingProblems,
  type SavedStepEntry,
  type ScriptAction,
  type SpecStep,
} from "@markdown-e2e/spec-format";
import { observePageCondition } from "./page-condition.ts";
import { describeElementLocator } from "./playwright-element-locator.ts";
import type { SavedElementChange, StepFailure } from "./run-report.ts";
import { describeScriptAction, performScriptAction } from "./script-action-replay.ts";
import { describeScriptCheck, evaluateScriptCheck } from "./script-check-replay.ts";
import type { StepInterpreter, StepRunContext } from "./step-interpreter.ts";

export type SavedStepReplayOutcome =
  | { status: "passed" }
  | { status: "passed-with-changes"; entry: SavedStepEntry; changes: SavedElementChange[] }
  | { status: "failed"; failure: StepFailure };

function describePageConditionForPeople(
  pageCondition: "settled" | "still-changing",
  timeoutMs: number,
): string {
  return pageCondition === "settled"
    ? `After waiting ${timeoutMs} ms the page had finished loading and was not changing, so this is the page as it is.`
    : `After waiting ${timeoutMs} ms the page was still loading or changing, so this may be a slow page rather than a wrong one.`;
}

export async function evaluateStepChecks(
  context: StepRunContext,
  step: SpecStep,
  checks: SavedStepEntry["checks"],
): Promise<StepFailure | undefined> {
  for (const check of checks) {
    const outcome = await evaluateScriptCheck(context.page, check, context.elementTimeoutMs);
    if (outcome.holds) continue;
    const pageCondition = await observePageCondition(context.page);
    return {
      kind: "expectation-not-met",
      pageCondition,
      message: `Expected "${step.expectations[check.expectation - 1] ?? ""}". Checked that ${describeScriptCheck(check)}, but ${outcome.observed}. ${describePageConditionForPeople(pageCondition, context.elementTimeoutMs)}`,
    };
  }
  return undefined;
}

async function failureForMissingElement(
  context: StepRunContext,
  action: ScriptAction,
  actionNumber: number,
  matchCount: number,
  detail: string,
): Promise<StepFailure> {
  const pageCondition = await observePageCondition(context.page);
  const locatorText =
    "locator" in action && action.locator ? describeElementLocator(action.locator) : "";
  return {
    kind: "saved-element-missing",
    pageCondition,
    message:
      `Action ${actionNumber} needs ${locatorText}, and ${matchCount} visible elements matched it; exactly one is needed. ${describePageConditionForPeople(pageCondition, context.elementTimeoutMs)} ${detail}`.trim(),
  };
}

export async function replaySavedStep(
  context: StepRunContext,
  step: SpecStep,
  savedEntry: SavedStepEntry,
  stepInterpreter: StepInterpreter | undefined,
): Promise<SavedStepReplayOutcome> {
  const bindingProblems = findExpectationBindingProblems(step, savedEntry.checks);
  if (bindingProblems.length > 0) {
    return {
      status: "failed",
      failure: {
        kind: "saved-check-does-not-match-expectation",
        message: bindingProblems.join(" "),
      },
    };
  }

  const uploadFileProblems = findUploadFileBindingProblems(step, savedEntry.actions);
  if (uploadFileProblems.length > 0) {
    return {
      status: "failed",
      failure: {
        kind: "saved-upload-file-not-named-by-step",
        message: uploadFileProblems.join(" "),
      },
    };
  }

  let entry = savedEntry;
  const changes: SavedElementChange[] = [];

  for (let actionIndex = 0; actionIndex < entry.actions.length; actionIndex += 1) {
    const action = entry.actions[actionIndex] as ScriptAction;
    const actionNumber = actionIndex + 1;
    const performed = await performScriptAction(context, action);
    if (performed.outcome === "performed") continue;
    if (performed.outcome === "action-failed") {
      return {
        status: "failed",
        failure: {
          kind: "action-failed",
          message: `Action ${actionNumber} (${describeScriptAction(action)}) failed: ${performed.message}`,
        },
      };
    }
    if (!stepInterpreter) {
      return {
        status: "failed",
        failure: await failureForMissingElement(
          context,
          action,
          actionNumber,
          performed.matchCount,
          "It was not re-found because this run does not use the LLM.",
        ),
      };
    }
    const refound = await stepInterpreter.refindSavedActionElement(
      context,
      step,
      entry,
      actionIndex,
    );
    if (!refound.refound) {
      return {
        status: "failed",
        failure: await failureForMissingElement(
          context,
          action,
          actionNumber,
          performed.matchCount,
          `It could not be re-found: ${refound.reason}`,
        ),
      };
    }
    const retried = await performScriptAction(context, refound.action);
    if (retried.outcome !== "performed") {
      return {
        status: "failed",
        failure: {
          kind: "action-failed",
          message: `Action ${actionNumber} was re-found as ${describeScriptAction(refound.action)}, but it could not be performed.`,
        },
      };
    }
    entry = { ...entry, actions: entry.actions.with(actionIndex, refound.action) };
    changes.push({ actionNumber, ...refound.change });
  }

  const checkFailure = await evaluateStepChecks(context, step, entry.checks);
  if (checkFailure) return { status: "failed", failure: checkFailure };
  if (changes.length > 0) return { status: "passed-with-changes", entry, changes };
  return { status: "passed" };
}
