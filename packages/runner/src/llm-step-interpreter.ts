import type { ElementFinder } from "@markdown-e2e/element-finder";
import {
  findExpectationBindingProblems,
  findUploadFileBindingProblems,
  listCheckClaimWords,
  listExpectationWordsNotChecked,
  type ScriptAction,
  type ScriptCheck,
  type SpecStep,
} from "@markdown-e2e/spec-format";
import { waitForSingleVisibleElement } from "./element-wait.ts";
import { waitForPageToSettle } from "./page-condition.ts";
import { describeElementLocator } from "./playwright-element-locator.ts";
import { refindActionElementByQuotedText } from "./quoted-text-element-refind.ts";
import type { StepFailure } from "./run-report.ts";
import { evaluateStepChecks } from "./saved-step-replay.ts";
import { describeScriptAction, performScriptAction } from "./script-action-replay.ts";
import type {
  DiscoveredStepOutcome,
  RefoundActionElementOutcome,
  StepInterpreter,
  StepRunContext,
} from "./step-interpreter.ts";

export const INTERPRETATION_ATTEMPTS_PER_LOOK = 2;
export const MAXIMUM_LOOKS_PER_STEP = 6;
export const PAGE_SETTLE_WAIT_BEFORE_LOOK_MS = 5_000;
export const FIRST_ACTION_GROUNDING_TIMEOUT_MS = 3_000;
export const RECHECK_TIMEOUT_ON_SETTLED_PAGE_MS = 2_000;

function couldNotInterpret(problems: readonly string[]): DiscoveredStepOutcome {
  return {
    discovered: false,
    failure: {
      kind: "could-not-interpret",
      message: `The LLM's proposals for this step were rejected ${INTERPRETATION_ATTEMPTS_PER_LOOK} times. Last problems: ${problems.join(" ")}`,
    },
  };
}

function listUnknownSecretProblems(
  actions: readonly ScriptAction[],
  context: StepRunContext,
): string[] {
  return actions.flatMap((action) =>
    action.kind === "fill" && action.secret && !context.secrets.secretNames.includes(action.secret)
      ? [`"${action.secret}" is not an available secret name.`]
      : [],
  );
}

function listWaysRecheckSaysLess(
  failedChecks: readonly ScriptCheck[],
  correctedChecks: readonly ScriptCheck[],
): string[] {
  if (correctedChecks.length !== failedChecks.length) {
    return ["The corrected reply has a different number of checks."];
  }
  return failedChecks.flatMap((failed, index) => {
    const corrected = correctedChecks[index] as ScriptCheck;
    const label = `Corrected check ${index + 1}`;
    if (corrected.kind !== failed.kind || corrected.expectation !== failed.expectation) {
      return [`${label} is a different kind of check or is for a different expectation.`];
    }
    const correctedWords = listCheckClaimWords([corrected]);
    const dropped = [...listCheckClaimWords([failed])].filter((word) => !correctedWords.has(word));
    if (dropped.length > 0) {
      return [`${label} no longer looks for ${dropped.map((word) => `"${word}"`).join(", ")}.`];
    }
    const tiesSeveralTextsToOneElement =
      failed.kind !== "url" && (failed.locator.containing?.length ?? 0) > 1;
    if (
      tiesSeveralTextsToOneElement &&
      corrected.kind !== "url" &&
      corrected.locator.role !== failed.locator.role
    ) {
      return [`${label} looks for the same texts in a different kind of element.`];
    }
    return [];
  });
}

function listDiscoveryNotes(step: SpecStep, checks: readonly ScriptCheck[]): string[] {
  return step.expectations.flatMap((expectation, index) => {
    const unchecked = listExpectationWordsNotChecked(
      expectation,
      checks.filter((check) => check.expectation === index + 1),
    );
    return unchecked.length > 0
      ? [
          `expectation ${index + 1}: the saved check does not look for the word(s) ${unchecked.map((word) => `"${word}"`).join(", ")}; quote the text that must appear if they matter`,
        ]
      : [];
  });
}

export function createLlmStepInterpreter(options: {
  elementFinder: ElementFinder;
}): StepInterpreter {
  const { elementFinder } = options;

  async function recheckAfterFailedChecks(
    context: StepRunContext,
    step: SpecStep,
    performedActions: readonly ScriptAction[],
    failedChecks: readonly ScriptCheck[],
    firstFailure: StepFailure,
  ): Promise<{ checks: readonly ScriptCheck[] } | { failure: StepFailure }> {
    const corrected = await elementFinder.proposeStepPlan({
      page: context.page,
      step,
      actionsAlreadyPerformed: performedActions,
      wanted: "checks-only",
      problemsWithPreviousProposal: [
        `Your checks were ${JSON.stringify(failedChecks)}. After waiting, one did not hold: ${firstFailure.message}`,
        "If a locator was wrong for the element the expectation describes (a wrong role, or a name used where the text is the element's content), return corrected checks that look for the same words. If the page simply does not show what is expected, return the same checks again.",
      ],
      secretDescriptions: context.secretDescriptions,
      redactSecretValues: context.secrets.redactSecretValues,
    });
    if (!corrected.usable) return { failure: firstFailure };
    const checks = corrected.proposal.checks;
    const problems = [
      ...findExpectationBindingProblems(step, checks),
      ...listWaysRecheckSaysLess(failedChecks, checks),
    ];
    if (problems.length > 0 || JSON.stringify(checks) === JSON.stringify(failedChecks)) {
      return { failure: firstFailure };
    }
    const recheckContext =
      firstFailure.pageCondition === "settled"
        ? {
            ...context,
            elementTimeoutMs: Math.min(
              context.elementTimeoutMs,
              RECHECK_TIMEOUT_ON_SETTLED_PAGE_MS,
            ),
          }
        : context;
    const secondFailure = await evaluateStepChecks(recheckContext, step, checks);
    return secondFailure ? { failure: firstFailure } : { checks };
  }

  return {
    async discoverStep(context, step): Promise<DiscoveredStepOutcome> {
      const performedActions: ScriptAction[] = [];
      let problems: string[] = [];
      let rejectionsThisLook = 0;

      const reject = (newProblems: string[]): DiscoveredStepOutcome | undefined => {
        problems = newProblems;
        rejectionsThisLook += 1;
        return rejectionsThisLook >= INTERPRETATION_ATTEMPTS_PER_LOOK
          ? couldNotInterpret(problems)
          : undefined;
      };

      for (let look = 1; look <= MAXIMUM_LOOKS_PER_STEP;) {
        await waitForPageToSettle(
          context.page,
          Math.min(context.elementTimeoutMs, PAGE_SETTLE_WAIT_BEFORE_LOOK_MS),
        );
        const proposed = await elementFinder.proposeStepPlan({
          page: context.page,
          step,
          actionsAlreadyPerformed: performedActions,
          wanted: "remaining-actions-and-checks",
          problemsWithPreviousProposal: problems,
          secretDescriptions: context.secretDescriptions,
          redactSecretValues: context.secrets.redactSecretValues,
        });
        if (!proposed.usable) {
          const failed = reject(proposed.problems);
          if (failed) return failed;
          continue;
        }
        const { actions, checks, needsAnotherLook } = proposed.proposal;
        const staticProblems = [
          ...listUnknownSecretProblems(actions, context),
          ...findUploadFileBindingProblems(step, actions),
          ...(needsAnotherLook && actions.length === 0
            ? ["You asked for another look without returning any action to perform first."]
            : []),
          ...(needsAnotherLook ? [] : findExpectationBindingProblems(step, checks)),
        ];
        if (staticProblems.length > 0) {
          const failed = reject(staticProblems);
          if (failed) return failed;
          continue;
        }

        let actionProblem: string | undefined;
        for (const [index, action] of actions.entries()) {
          const groundingContext =
            index === 0
              ? {
                  ...context,
                  elementTimeoutMs: Math.min(
                    context.elementTimeoutMs,
                    FIRST_ACTION_GROUNDING_TIMEOUT_MS,
                  ),
                }
              : context;
          const performed = await performScriptAction(groundingContext, action);
          if (performed.outcome === "performed") {
            performedActions.push(action);
            continue;
          }
          actionProblem =
            performed.outcome === "element-not-found"
              ? `Your action "${describeScriptAction(action)}" was not performed: its locator matched ${performed.matchCount} visible elements, and exactly one is needed. The actions before it were performed.`
              : `Your action "${describeScriptAction(action)}" failed: ${performed.message}. The actions before it were performed.`;
          break;
        }
        if (actionProblem) {
          const failed = reject([actionProblem]);
          if (failed) return failed;
          continue;
        }

        if (needsAnotherLook) {
          look += 1;
          problems = [];
          rejectionsThisLook = 0;
          continue;
        }

        let savedChecks: readonly ScriptCheck[] = checks;
        const notes: string[] = [];
        const checkFailure = await evaluateStepChecks(context, step, checks);
        if (checkFailure) {
          const rechecked = await recheckAfterFailedChecks(
            context,
            step,
            performedActions,
            checks,
            checkFailure,
          );
          if ("failure" in rechecked) return { discovered: false, failure: rechecked.failure };
          savedChecks = rechecked.checks;
          notes.push(
            "the first checks proposed did not hold and were corrected once to look for the same words through a different locator; read the saved checks",
          );
        }
        return {
          discovered: true,
          entry: {
            stepHash: step.stepHash,
            stepText: step.text,
            actions: performedActions,
            checks: [...savedChecks],
          },
          notes: [...notes, ...listDiscoveryNotes(step, savedChecks)],
        };
      }
      return {
        discovered: false,
        failure: {
          kind: "could-not-interpret",
          message: `The step was not finished after ${MAXIMUM_LOOKS_PER_STEP} looks at the page.`,
        },
      };
    },

    async refindSavedActionElement(
      context,
      step,
      entry,
      actionIndex,
    ): Promise<RefoundActionElementOutcome> {
      const action = entry.actions[actionIndex];
      if (!action || !("locator" in action) || !action.locator) {
        return { refound: false, reason: "the action has no element to re-find" };
      }
      const oldLocator = action.locator;
      await waitForPageToSettle(
        context.page,
        Math.min(context.elementTimeoutMs, PAGE_SETTLE_WAIT_BEFORE_LOOK_MS),
      );

      const byQuotedText = await refindActionElementByQuotedText(
        context.page,
        step,
        entry,
        actionIndex,
      );
      if (byQuotedText) {
        return {
          refound: true,
          action: { ...action, locator: byQuotedText },
          change: { foundBy: "quoted-text", oldLocator, newLocator: byQuotedText },
        };
      }

      let problems: string[] = [];
      for (let attempt = 1; attempt <= INTERPRETATION_ATTEMPTS_PER_LOOK; attempt += 1) {
        const proposed = await elementFinder.proposeActionElement({
          page: context.page,
          step,
          actions: entry.actions,
          missingActionIndex: actionIndex,
          problemsWithPreviousProposal: problems,
          redactSecretValues: context.secrets.redactSecretValues,
        });
        if (!proposed.usable) {
          problems = proposed.problems;
          continue;
        }
        const newLocator = proposed.proposal;
        const waited = await waitForSingleVisibleElement(
          context.page,
          newLocator,
          Math.min(context.elementTimeoutMs, FIRST_ACTION_GROUNDING_TIMEOUT_MS),
        );
        if (waited.found) {
          return {
            refound: true,
            action: { ...action, locator: newLocator },
            change: { foundBy: "llm", oldLocator, newLocator },
          };
        }
        problems = [
          `Your locator (${describeElementLocator(newLocator)}) matched ${waited.matchCount} visible elements, and exactly one is needed.`,
        ];
      }
      return {
        refound: false,
        reason: `the LLM's proposals were rejected ${INTERPRETATION_ATTEMPTS_PER_LOOK} times. ${problems.join(" ")}`,
      };
    },
  };
}
