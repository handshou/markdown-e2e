import type { LlmProvider } from "@markdown-e2e/llm-provider";
import type { ElementFinder } from "./element-finder-interface.ts";
import {
  createPlaywrightSnapshotFinder,
  PLAYWRIGHT_SNAPSHOT_FINDER_NAME,
} from "./playwright-snapshot-finder.ts";

export const KNOWN_ELEMENT_FINDER_NAMES = [PLAYWRIGHT_SNAPSHOT_FINDER_NAME] as const;

export class UnknownElementFinderError extends Error {
  constructor(finderName: string) {
    super(
      `Unknown element finder: ${finderName}. Available: ${KNOWN_ELEMENT_FINDER_NAMES.join(", ")}`,
    );
    this.name = "UnknownElementFinderError";
  }
}

export function createElementFinderByName(
  finderName: string,
  options: { llmProvider: LlmProvider; llmCallTimeoutMs: number },
): ElementFinder {
  if (finderName === PLAYWRIGHT_SNAPSHOT_FINDER_NAME)
    return createPlaywrightSnapshotFinder(options);
  throw new UnknownElementFinderError(finderName);
}
