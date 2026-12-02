import type { ElementLocator, ElementStateCheckKind, ScriptCheck } from "@markdown-e2e/spec-format";
import type { Page } from "playwright";
import { countVisibleMatches, isNavigationInterruption, pollUntil } from "./element-wait.ts";
import { buildPlaywrightLocator, describeElementLocator } from "./playwright-element-locator.ts";

const ELEMENT_STATE_READ_TIMEOUT_MS = 1000;

export type CheckReplayOutcome = { holds: true } | { holds: false; observed: string };

export function describeScriptCheck(check: ScriptCheck): string {
  switch (check.kind) {
    case "visible":
      return `${describeElementLocator(check.locator)} is visible`;
    case "hidden":
      return `${describeElementLocator(check.locator)} is not visible`;
    case "disabled":
      return `${describeElementLocator(check.locator)} is disabled`;
    case "enabled":
      return `${describeElementLocator(check.locator)} is enabled`;
    case "count":
      return `there are exactly ${check.count} of ${describeElementLocator(check.locator)}`;
    case "value":
      return `${describeElementLocator(check.locator)} has the value "${check.value}"`;
    case "url":
      return check.pathMatch === "contains"
        ? `the address contains ${check.path}`
        : `the address is ${check.path}`;
  }
}

function readPagePath(page: Page): string {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
}

async function readSingleInputValue(page: Page, check: Extract<ScriptCheck, { kind: "value" }>) {
  try {
    const element = buildPlaywrightLocator(page, check.locator);
    const matchCount = await element.count();
    if (matchCount !== 1) return { matchCount, value: undefined };
    return { matchCount, value: await element.inputValue({ timeout: 1000 }) };
  } catch (error) {
    if (isNavigationInterruption(error)) return { matchCount: 0, value: undefined };
    return { matchCount: 1, value: undefined };
  }
}

type SingleElementStateRead = { matchCount: number; state: ElementStateCheckKind | undefined };

async function readSingleElementState(
  page: Page,
  locator: ElementLocator,
): Promise<SingleElementStateRead> {
  const matchCount = await countVisibleMatches(page, locator);
  if (matchCount !== 1) return { matchCount, state: undefined };
  try {
    const disabled = await buildPlaywrightLocator(page, locator).isDisabled({
      timeout: ELEMENT_STATE_READ_TIMEOUT_MS,
    });
    return { matchCount, state: disabled ? "disabled" : "enabled" };
  } catch {
    return { matchCount: await countVisibleMatches(page, locator), state: undefined };
  }
}

export async function evaluateScriptCheck(
  page: Page,
  check: ScriptCheck,
  timeoutMs: number,
): Promise<CheckReplayOutcome> {
  switch (check.kind) {
    case "visible": {
      const waited = await pollUntil({
        timeoutMs,
        observe: () => countVisibleMatches(page, check.locator),
        isDone: (matchCount) => matchCount >= 1,
      });
      return waited.done
        ? { holds: true }
        : { holds: false, observed: "no visible element matched" };
    }
    case "hidden": {
      const waited = await pollUntil({
        timeoutMs,
        observe: () => countVisibleMatches(page, check.locator),
        isDone: (matchCount) => matchCount === 0,
      });
      return waited.done
        ? { holds: true }
        : { holds: false, observed: `${waited.observed} visible element(s) still matched` };
    }
    case "disabled":
    case "enabled": {
      const waited = await pollUntil({
        timeoutMs,
        observe: () => readSingleElementState(page, check.locator),
        isDone: (read) => read.state === check.kind,
      });
      if (waited.done) return { holds: true };
      const { matchCount, state } = waited.observed;
      return {
        holds: false,
        observed:
          state === undefined
            ? matchCount === 1
              ? "the state of the one matching element could not be read"
              : `${matchCount} visible element(s) matched, and exactly one is needed`
            : `the element was ${state}`,
      };
    }
    case "count": {
      const waited = await pollUntil({
        timeoutMs,
        observe: () => countVisibleMatches(page, check.locator),
        isDone: (matchCount) => matchCount === check.count,
      });
      return waited.done
        ? { holds: true }
        : { holds: false, observed: `${waited.observed} visible element(s) matched` };
    }
    case "value": {
      const waited = await pollUntil({
        timeoutMs,
        observe: () => readSingleInputValue(page, check),
        isDone: (read) => read.value === check.value,
      });
      if (waited.done) return { holds: true };
      const { matchCount, value } = waited.observed;
      return {
        holds: false,
        observed:
          value === undefined
            ? `${matchCount} visible element(s) matched, so no value could be read`
            : `the value was "${value}"`,
      };
    }
    case "url": {
      const waited = await pollUntil({
        timeoutMs,
        observe: async () => readPagePath(page),
        isDone: (path) =>
          check.pathMatch === "contains" ? path.includes(check.path) : path === check.path,
      });
      return waited.done
        ? { holds: true }
        : { holds: false, observed: `the address was ${waited.observed}` };
    }
  }
}
