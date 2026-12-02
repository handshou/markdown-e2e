import {
  type ElementLocator,
  extractQuotedStrings,
  type SavedStepEntry,
  type SpecStep,
} from "@markdown-e2e/spec-format";
import type { Page } from "playwright";
import { countVisibleMatches } from "./element-wait.ts";

function listLocatorNamesUsedByOtherActions(
  entry: SavedStepEntry,
  actionIndex: number,
): Set<string> {
  const names = new Set<string>();
  entry.actions.forEach((action, index) => {
    if (index === actionIndex || !("locator" in action) || !action.locator) return;
    for (const text of [action.locator.name, action.locator.text]) if (text) names.add(text);
  });
  return names;
}

function withQuotedText(oldLocator: ElementLocator, quoted: string): ElementLocator | undefined {
  if (oldLocator.role !== undefined && oldLocator.name !== undefined) {
    const { nameMatch: _nameMatch, ...rest } = oldLocator;
    return { ...rest, name: quoted };
  }
  if (oldLocator.text !== undefined) {
    const { textMatch: _textMatch, ...rest } = oldLocator;
    return { ...rest, text: quoted };
  }
  return undefined;
}

export async function refindActionElementByQuotedText(
  page: Page,
  step: SpecStep,
  entry: SavedStepEntry,
  actionIndex: number,
): Promise<ElementLocator | undefined> {
  const action = entry.actions[actionIndex];
  if (!action || !("locator" in action) || !action.locator) return undefined;
  const usedElsewhere = listLocatorNamesUsedByOtherActions(entry, actionIndex);
  const matching: ElementLocator[] = [];
  for (const quoted of new Set(extractQuotedStrings(step.text))) {
    if (usedElsewhere.has(quoted)) continue;
    const candidate = withQuotedText(action.locator, quoted);
    if (candidate && (await countVisibleMatches(page, candidate)) === 1) matching.push(candidate);
  }
  return matching.length === 1 ? matching[0] : undefined;
}
