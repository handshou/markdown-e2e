import type { SpecStep } from "./markdown-spec-parser.ts";
import type { ScriptAction } from "./script-file-schema.ts";
import { extractQuotedStrings } from "./spec-word-tokens.ts";

const BACKTICK_SPAN = /`([^`\n]+)`/g;

export function listFilePathsNamedByStep(stepText: string): string[] {
  const inBackticks = [...stepText.matchAll(BACKTICK_SPAN)].map((match) => match[1] ?? "");
  return [...extractQuotedStrings(stepText), ...inBackticks].map((named) => named.trim());
}

export function findUploadFileBindingProblems(
  step: Pick<SpecStep, "text">,
  actions: readonly ScriptAction[],
): string[] {
  const namedByStep = listFilePathsNamedByStep(step.text);
  return actions.flatMap((action, index) =>
    action.kind === "upload" && !namedByStep.includes(action.file)
      ? [
          `Action ${index + 1} uploads the file ${action.file}, and the step does not name that file. An upload may only use a path that the step writes in quotes or backticks.`,
        ]
      : [],
  );
}
