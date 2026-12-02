import type { ProjectSecrets } from "@markdown-e2e/credentials";
import type { ScriptAction } from "@markdown-e2e/spec-format";
import type { Page } from "playwright";
import { waitForSingleVisibleElement } from "./element-wait.ts";
import { describeElementLocator } from "./playwright-element-locator.ts";
import { EnvironmentError } from "./run-errors.ts";
import { resolveUploadFileInsideProject } from "./upload-file-in-project.ts";

export type ActionReplayContext = {
  page: Page;
  projectDirectory: string;
  baseUrl: string;
  elementTimeoutMs: number;
  secrets: ProjectSecrets;
};

export type ActionReplayOutcome =
  | { outcome: "performed" }
  | { outcome: "element-not-found"; matchCount: number }
  | { outcome: "action-failed"; message: string };

export function describeScriptAction(action: ScriptAction): string {
  switch (action.kind) {
    case "navigate":
      return `navigate to ${action.path}`;
    case "fill":
      return `fill ${describeElementLocator(action.locator)} with ${
        action.secret ? `secret ${action.secret}` : `"${action.value}"`
      }`;
    case "select":
      return `select "${action.option}" in ${describeElementLocator(action.locator)}`;
    case "upload":
      return `upload ${action.file} through ${describeElementLocator(action.locator)}`;
    case "press":
      return action.locator
        ? `press ${action.key} on ${describeElementLocator(action.locator)}`
        : `press ${action.key}`;
    default:
      return `${action.kind} ${describeElementLocator(action.locator)}`;
  }
}

function firstLineOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
}

export async function performScriptAction(
  context: ActionReplayContext,
  action: ScriptAction,
): Promise<ActionReplayOutcome> {
  const { page, elementTimeoutMs } = context;

  if (action.kind === "navigate") {
    try {
      await page.goto(new URL(action.path, context.baseUrl).href, { timeout: elementTimeoutMs });
    } catch (error) {
      if (/net::ERR_|NS_ERROR_/.test(firstLineOf(error))) {
        throw new EnvironmentError(
          `App did not answer while navigating to ${action.path}: ${firstLineOf(error)}`,
        );
      }
      return { outcome: "action-failed", message: firstLineOf(error) };
    }
    return { outcome: "performed" };
  }

  if (action.kind === "press" && !action.locator) {
    await page.keyboard.press(action.key);
    return { outcome: "performed" };
  }

  const locator = action.locator;
  if (!locator) return { outcome: "action-failed", message: "the action has no element" };
  let uploadFilePath = "";
  if (action.kind === "upload") {
    const resolved = await resolveUploadFileInsideProject(context.projectDirectory, action.file);
    if (!resolved.allowed) return { outcome: "action-failed", message: resolved.reason };
    uploadFilePath = resolved.absolutePath;
  }
  const waited = await waitForSingleVisibleElement(page, locator, elementTimeoutMs);
  if (!waited.found) return { outcome: "element-not-found", matchCount: waited.matchCount };
  const element = waited.element;
  const timeout = { timeout: elementTimeoutMs };

  try {
    switch (action.kind) {
      case "click":
        await element.click(timeout);
        break;
      case "fill":
        if (action.secret && new URL(page.url()).origin !== new URL(context.baseUrl).origin) {
          return {
            outcome: "action-failed",
            message: `Secret not typed: the page is on ${new URL(page.url()).origin}, not on the app under test`,
          };
        }
        await element.fill(
          action.secret ? context.secrets.readSecretValue(action.secret) : (action.value ?? ""),
          timeout,
        );
        break;
      case "select":
        await element.selectOption({ label: action.option }, timeout);
        break;
      case "check":
        await element.check(timeout);
        break;
      case "uncheck":
        await element.uncheck(timeout);
        break;
      case "hover":
        await element.hover(timeout);
        break;
      case "press":
        await element.press(action.key, timeout);
        break;
      case "upload": {
        const [fileChooser] = await Promise.all([
          page.waitForEvent("filechooser", timeout),
          element.click(timeout),
        ]);
        await fileChooser.setFiles(uploadFilePath, timeout);
        break;
      }
    }
  } catch (error) {
    if (error instanceof Error && error.name === "SecretValueMissingError") throw error;
    return { outcome: "action-failed", message: firstLineOf(error) };
  }
  return { outcome: "performed" };
}
