import { computeStepHash, type StepHash } from "./step-hash.ts";

export type SpecStep = {
  number: number;
  text: string;
  expectations: string[];
  stepHash: StepHash;
  sourceLine: number;
};

export type ParsedSpec = {
  app: string;
  title: string;
  steps: SpecStep[];
};

export class SpecFormatError extends Error {
  readonly sourceLine: number;
  constructor(message: string, sourceLine: number) {
    super(`Spec format error at line ${sourceLine}: ${message}`);
    this.name = "SpecFormatError";
    this.sourceLine = sourceLine;
  }
}

type StepDraft = { textParts: string[]; expectationParts: string[][]; sourceLine: number };

const STEP_LINE = /^(\d+)[.)]\s+(.*)$/;
const BULLET_LINE = /^\s+[-*+]\s+(.*)$/;
const EXPECT_PREFIX = /^expect(?:ed)?\s*:\s*/i;

function readFrontmatter(lines: string[]): { fields: Map<string, string>; bodyStart: number } {
  const fields = new Map<string, string>();
  if (lines[0]?.trim() !== "---") return { fields, bodyStart: 0 };
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim() === "---") return { fields, bodyStart: index + 1 };
    if (line.trim() === "") continue;
    const separator = line.indexOf(":");
    if (separator < 1) {
      throw new SpecFormatError("frontmatter lines must look like `key: value`", index + 1);
    }
    fields.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  throw new SpecFormatError("frontmatter opened with --- is never closed", 1);
}

function joinParts(parts: string[]): string {
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function parseMarkdownSpec(source: string): ParsedSpec {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const { fields, bodyStart } = readFrontmatter(lines);
  const app = fields.get("app");
  if (!app) {
    throw new SpecFormatError("the frontmatter must name the app under test, as `app: <name>`", 1);
  }

  let title = "";
  const drafts: StepDraft[] = [];
  let current: StepDraft | undefined;
  let insideCodeFence = false;

  for (let index = bodyStart; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim().startsWith("```")) {
      insideCodeFence = !insideCodeFence;
      continue;
    }
    if (insideCodeFence || line.trim() === "") continue;

    const stepMatch = STEP_LINE.exec(line);
    if (stepMatch) {
      current = { textParts: [stepMatch[2] ?? ""], expectationParts: [], sourceLine: index + 1 };
      drafts.push(current);
      continue;
    }
    if (/^#\s+/.test(line)) {
      if (!title) title = line.replace(/^#\s+/, "").trim();
      current = undefined;
      continue;
    }
    if (/^\S/.test(line)) {
      current = undefined;
      continue;
    }
    if (!current) continue;

    const bulletMatch = BULLET_LINE.exec(line);
    if (bulletMatch) {
      const bulletText = bulletMatch[1] ?? "";
      if (EXPECT_PREFIX.test(bulletText)) {
        current.expectationParts.push([bulletText.replace(EXPECT_PREFIX, "")]);
      } else {
        current.textParts.push(bulletText);
      }
      continue;
    }
    const openExpectation = current.expectationParts.at(-1);
    if (openExpectation) openExpectation.push(line.trim());
    else current.textParts.push(line.trim());
  }

  if (drafts.length === 0) {
    throw new SpecFormatError("no numbered steps found; write steps as `1. Do something`", 1);
  }

  const steps = drafts.map((draft, index): SpecStep => {
    const text = joinParts(draft.textParts);
    const expectations = draft.expectationParts.map(joinParts);
    if (!text) throw new SpecFormatError("a step has no text", draft.sourceLine);
    if (expectations.includes("")) {
      throw new SpecFormatError("an `Expect:` bullet has no text", draft.sourceLine);
    }
    return {
      number: index + 1,
      text,
      expectations,
      stepHash: computeStepHash(text, expectations),
      sourceLine: draft.sourceLine,
    };
  });

  return { app, title: title || "Untitled spec", steps };
}
