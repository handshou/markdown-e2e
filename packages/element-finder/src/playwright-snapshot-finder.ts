import {
  LlmCallTimedOutError,
  LlmOutputInvalidError,
  type LlmProvider,
} from "@markdown-e2e/llm-provider";
import type { Page } from "playwright";
import type { ElementFinder, FinderProposal } from "./element-finder-interface.ts";
import {
  buildActionElementPrompt,
  buildStepPlanPrompt,
  ELEMENT_FINDER_SYSTEM_PROMPT,
  type PageSnapshotForPrompt,
} from "./page-snapshot-prompt.ts";
import {
  ACTION_ELEMENT_JSON_SCHEMA,
  parseActionElementOutput,
  parseStepPlanOutput,
  STEP_PLAN_JSON_SCHEMA,
} from "./step-plan-json-schema.ts";

export const PLAYWRIGHT_SNAPSHOT_FINDER_NAME = "playwright-snapshot";

async function readPageSnapshotForPrompt(
  page: Page,
  redactSecretValues: (text: string) => string,
): Promise<PageSnapshotForPrompt> {
  const snapshot = await page.locator("body").ariaSnapshot();
  const url = new URL(page.url());
  return {
    path: redactSecretValues(`${url.pathname}${url.search}`),
    title: redactSecretValues(await page.title()),
    snapshot: redactSecretValues(snapshot),
  };
}

async function askProvider<Proposal>(
  llmProvider: LlmProvider,
  llmCallTimeoutMs: number,
  prompt: string,
  jsonSchema: Record<string, unknown>,
  parseOutput: (output: unknown) => FinderProposal<Proposal>,
): Promise<FinderProposal<Proposal>> {
  try {
    const response = await llmProvider.requestStructuredOutput({
      systemPrompt: ELEMENT_FINDER_SYSTEM_PROMPT,
      prompt,
      jsonSchema,
      timeoutMs: llmCallTimeoutMs,
    });
    return parseOutput(response.output);
  } catch (error) {
    if (error instanceof LlmCallTimedOutError || error instanceof LlmOutputInvalidError) {
      return { usable: false, problems: [error.message] };
    }
    throw error;
  }
}

export function createPlaywrightSnapshotFinder(options: {
  llmProvider: LlmProvider;
  llmCallTimeoutMs: number;
}): ElementFinder {
  const { llmProvider, llmCallTimeoutMs } = options;
  return {
    finderName: PLAYWRIGHT_SNAPSHOT_FINDER_NAME,
    async proposeStepPlan(request) {
      const prompt = buildStepPlanPrompt({
        step: request.step,
        actionsAlreadyPerformed: request.actionsAlreadyPerformed,
        wanted: request.wanted,
        problemsWithPreviousProposal: request.problemsWithPreviousProposal,
        secretDescriptions: request.secretDescriptions,
        page: await readPageSnapshotForPrompt(request.page, request.redactSecretValues),
      });
      return askProvider(
        llmProvider,
        llmCallTimeoutMs,
        prompt,
        STEP_PLAN_JSON_SCHEMA,
        parseStepPlanOutput,
      );
    },
    async proposeActionElement(request) {
      const prompt = buildActionElementPrompt({
        step: request.step,
        actions: request.actions,
        missingActionIndex: request.missingActionIndex,
        problemsWithPreviousProposal: request.problemsWithPreviousProposal,
        page: await readPageSnapshotForPrompt(request.page, request.redactSecretValues),
      });
      return askProvider(
        llmProvider,
        llmCallTimeoutMs,
        prompt,
        ACTION_ELEMENT_JSON_SCHEMA,
        parseActionElementOutput,
      );
    },
  };
}
