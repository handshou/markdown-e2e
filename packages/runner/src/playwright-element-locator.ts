import { buildWholeWordPattern, type ElementLocator } from "@markdown-e2e/spec-format";
import type { Locator, Page } from "playwright";

type AriaRole = Parameters<Page["getByRole"]>[0];

export function buildPlaywrightLocator(page: Page, locator: ElementLocator): Locator {
  const scope: Page | Locator = locator.within
    ? buildPlaywrightLocator(page, locator.within)
    : page;
  let built: Locator;
  if (locator.role !== undefined) {
    const name =
      locator.name === undefined
        ? {}
        : locator.nameMatch === "contains"
          ? { name: buildWholeWordPattern(locator.name) }
          : { name: locator.name, exact: true };
    built = scope.getByRole(locator.role as AriaRole, name);
  } else if (locator.testId !== undefined) {
    built = scope.getByTestId(locator.testId);
  } else if (locator.textMatch === "contains") {
    built = scope.getByText(buildWholeWordPattern(locator.text ?? ""));
  } else {
    built = scope.getByText(locator.text ?? "", { exact: true });
  }
  for (const containedText of locator.containing ?? []) {
    const wholeWords = page.getByText(buildWholeWordPattern(containedText));
    built = built.filter({ has: wholeWords }).or(built.and(wholeWords));
  }
  built = built.filter({ visible: true });
  if (locator.ordinal !== undefined) {
    built = locator.ordinal > 0 ? built.nth(locator.ordinal - 1) : built.nth(locator.ordinal);
  }
  return built;
}

export function describeElementLocator(locator: ElementLocator): string {
  const parts: string[] = [];
  if (locator.role !== undefined) {
    parts.push(locator.role);
    if (locator.name !== undefined) {
      parts.push(
        locator.nameMatch === "contains" ? `named like "${locator.name}"` : `"${locator.name}"`,
      );
    }
  } else if (locator.testId !== undefined) {
    parts.push(`test id "${locator.testId}"`);
  } else {
    parts.push(
      locator.textMatch === "contains" ? `text like "${locator.text}"` : `text "${locator.text}"`,
    );
  }
  if (locator.containing) {
    parts.push(`containing ${locator.containing.map((text) => `"${text}"`).join(" and ")}`);
  }
  if (locator.ordinal !== undefined) parts.push(`(match ${locator.ordinal})`);
  if (locator.within) parts.push(`within ${describeElementLocator(locator.within)}`);
  return parts.join(" ");
}
