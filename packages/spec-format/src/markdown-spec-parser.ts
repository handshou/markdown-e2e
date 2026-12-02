import { computeStepHash, type StepHash } from "./step-hash.ts";

export type SpecStep = {
  number: number;
  text: string;
  expectations: string[];
  stepHash: StepHash;
  sourceLine: number;
};

export type SpecPrerequisite = {
  id: string;
  sentence: string;
  neededFromStep: number;
  sourceLine: number;
};

export type ParsedSpec = {
  app: string;
  title: string;
  prerequisites: SpecPrerequisite[];
  steps: SpecStep[];
};

export const PREREQUISITE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export class SpecFormatError extends Error {
  readonly sourceLine: number;
  constructor(message: string, sourceLine: number) {
    super(`Spec format error at line ${sourceLine}: ${message}`);
    this.name = "SpecFormatError";
    this.sourceLine = sourceLine;
  }
}

type StepDraft = { textParts: string[]; expectationParts: string[][]; sourceLine: number };
type PrerequisiteDraft = { textParts: string[]; sourceLine: number };

const STEP_LINE = /^(\d+)[.)]\s+(.*)$/;
const BULLET_LINE = /^\s+[-*+]\s+(.*)$/;
const EXPECT_PREFIX = /^expect(?:ed)?\s*:\s*/i;
const HEADING_LINE = /^#{1,6}\s+/;
const PREREQUISITES_HEADING_LINE = /^##\s+prerequisites\s*#*\s*$/i;
const TOP_LEVEL_BULLET_LINE = /^[-*+]\s+(.*)$/;
const BACKTICK_SPAN = /`([^`]*)`/g;
const NEEDED_FROM_STEP = /\(\s*needed\s+from\s+step\s+(\d+)\s*\)/i;
const NEEDED_FROM_STEP_ATTEMPT = /\(\s*needed\b/i;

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

function readPrerequisite(draft: PrerequisiteDraft, stepCount: number): SpecPrerequisite {
  const text = joinParts(draft.textParts);
  const ids = [...text.matchAll(BACKTICK_SPAN)].map((match) => (match[1] ?? "").trim());
  const id = ids[0];
  if (ids.length !== 1 || id === undefined) {
    throw new SpecFormatError(
      "a prerequisite needs exactly one id in backticks, as `- The test user has an order. `seeded-order``",
      draft.sourceLine,
    );
  }
  if (!PREREQUISITE_ID_PATTERN.test(id)) {
    throw new SpecFormatError(
      `prerequisite id \`${id}\` may only use letters, digits, dots, dashes and underscores`,
      draft.sourceLine,
    );
  }
  const neededMatch = NEEDED_FROM_STEP.exec(text);
  const sentence = joinParts([text.replace(BACKTICK_SPAN, " ").replace(NEEDED_FROM_STEP, " ")]);
  if (NEEDED_FROM_STEP_ATTEMPT.test(sentence)) {
    throw new SpecFormatError(
      `prerequisite \`${id}\` says when it is needed in a form that is not understood; write \`(needed from step 3)\``,
      draft.sourceLine,
    );
  }
  if (!sentence) {
    throw new SpecFormatError(
      `prerequisite \`${id}\` has no sentence saying what must be true`,
      draft.sourceLine,
    );
  }
  const neededFromStep = neededMatch ? Number(neededMatch[1]) : 1;
  if (neededFromStep < 1 || neededFromStep > stepCount) {
    throw new SpecFormatError(
      `prerequisite \`${id}\` is needed from step ${neededFromStep}, and the spec has steps 1 to ${stepCount}`,
      draft.sourceLine,
    );
  }
  return { id, sentence, neededFromStep, sourceLine: draft.sourceLine };
}

function readPrerequisites(drafts: PrerequisiteDraft[], stepCount: number): SpecPrerequisite[] {
  const prerequisites = drafts.map((draft) => readPrerequisite(draft, stepCount));
  const seenIds = new Set<string>();
  for (const prerequisite of prerequisites) {
    if (seenIds.has(prerequisite.id)) {
      throw new SpecFormatError(
        `prerequisite \`${prerequisite.id}\` is listed twice`,
        prerequisite.sourceLine,
      );
    }
    seenIds.add(prerequisite.id);
  }
  return prerequisites;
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
  const prerequisiteDrafts: PrerequisiteDraft[] = [];
  let current: StepDraft | undefined;
  let currentPrerequisite: PrerequisiteDraft | undefined;
  let insidePrerequisites = false;
  let prerequisitesSectionSeen = false;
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
      insidePrerequisites = false;
      continue;
    }
    if (PREREQUISITES_HEADING_LINE.test(line)) {
      if (drafts.length > 0) {
        throw new SpecFormatError(
          "the Prerequisites section must come before the first step",
          index + 1,
        );
      }
      if (prerequisitesSectionSeen) {
        throw new SpecFormatError("a spec has one Prerequisites section", index + 1);
      }
      prerequisitesSectionSeen = true;
      insidePrerequisites = true;
      currentPrerequisite = undefined;
      current = undefined;
      continue;
    }
    if (HEADING_LINE.test(line)) insidePrerequisites = false;
    if (insidePrerequisites) {
      const prerequisiteBullet = TOP_LEVEL_BULLET_LINE.exec(line);
      if (prerequisiteBullet) {
        currentPrerequisite = { textParts: [prerequisiteBullet[1] ?? ""], sourceLine: index + 1 };
        prerequisiteDrafts.push(currentPrerequisite);
      } else if (/^\s/.test(line) && currentPrerequisite) {
        currentPrerequisite.textParts.push(line.trim());
      } else {
        currentPrerequisite = undefined;
      }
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

  return {
    app,
    title: title || "Untitled spec",
    prerequisites: readPrerequisites(prerequisiteDrafts, steps.length),
    steps,
  };
}
