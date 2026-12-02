import type { ElementLocator } from "@markdown-e2e/spec-format";
import type { Locator, Page } from "playwright";
import { buildPlaywrightLocator } from "./playwright-element-locator.ts";

export const ELEMENT_POLL_INTERVAL_MS = 100;

export type SingleElementWaitResult =
  | { found: true; element: Locator }
  | { found: false; matchCount: number };

export async function pollUntil<Observed>(options: {
  timeoutMs: number;
  observe: () => Promise<Observed>;
  isDone: (observed: Observed) => boolean;
}): Promise<{ done: boolean; observed: Observed }> {
  const deadline = Date.now() + options.timeoutMs;
  for (;;) {
    const observed = await options.observe();
    if (options.isDone(observed)) return { done: true, observed };
    if (Date.now() >= deadline) return { done: false, observed };
    await new Promise((resolve) => setTimeout(resolve, ELEMENT_POLL_INTERVAL_MS));
  }
}

export async function countVisibleMatches(page: Page, locator: ElementLocator): Promise<number> {
  try {
    return await buildPlaywrightLocator(page, locator).count();
  } catch (error) {
    if (isNavigationInterruption(error)) return 0;
    throw error;
  }
}

export function isNavigationInterruption(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return /Execution context was destroyed|navigating|frame was detached/i.test(message);
}

export async function waitForSingleVisibleElement(
  page: Page,
  locator: ElementLocator,
  timeoutMs: number,
): Promise<SingleElementWaitResult> {
  const waited = await pollUntil({
    timeoutMs,
    observe: () => countVisibleMatches(page, locator),
    isDone: (matchCount) => matchCount === 1,
  });
  if (waited.done) return { found: true, element: buildPlaywrightLocator(page, locator) };
  return { found: false, matchCount: waited.observed };
}
