import type { ElementLocator } from "@markdown-e2e/spec-format";
import type { Locator, Page } from "playwright";

type AriaRole = Parameters<Page["getByRole"]>[0];

export function buildPlaywrightLocator(page: Page, locator: ElementLocator): Locator {
  const scope: Page | Locator = locator.within
    ? buildPlaywrightLocator(page, locator.within)
    : page;
  let built: Locator;
  if (locator.role !== undefined) {
    built = scope.getByRole(
      locator.role as AriaRole,
      locator.name === undefined
        ? {}
        : { name: locator.name, exact: locator.nameMatch !== "contains" },
    );
  } else if (locator.testId !== undefined) {
    built = scope.getByTestId(locator.testId);
  } else {
    built = scope.getByText(locator.text ?? "", { exact: locator.textMatch !== "contains" });
  }
  for (const containedText of locator.containing ?? []) {
    built = built.filter({ hasText: containedText });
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
