import { z } from "zod";
import type { StepHash } from "./step-hash.ts";

export const SCRIPT_FILE_SCHEMA_VERSION = 1;

export type TextMatchMode = "exact" | "contains";

export type ElementLocator = {
  role?: string;
  name?: string;
  nameMatch?: TextMatchMode;
  text?: string;
  textMatch?: TextMatchMode;
  testId?: string;
  containing?: string[];
  ordinal?: number;
  within?: ElementLocator;
};

const textMatchModeSchema = z.enum(["exact", "contains"]);

const locatorFieldSchemas = {
  role: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  nameMatch: textMatchModeSchema.optional(),
  text: z.string().min(1).optional(),
  textMatch: textMatchModeSchema.optional(),
  testId: z.string().min(1).optional(),
  containing: z.array(z.string().min(1)).min(1).optional(),
  ordinal: z.number().int().optional(),
};

function describeLocatorShapeProblem(locator: ElementLocator): string | undefined {
  const anchors = [locator.role, locator.text, locator.testId].filter(
    (anchor) => anchor !== undefined,
  );
  if (anchors.length !== 1) return "a locator needs exactly one of role, text or testId";
  if (locator.name !== undefined && locator.role === undefined) return "name needs a role";
  if (locator.nameMatch !== undefined && locator.name === undefined)
    return "nameMatch needs a name";
  if (locator.textMatch !== undefined && locator.text === undefined) return "textMatch needs text";
  if (locator.ordinal === 0) return "ordinal counts from 1, or from -1 for the last match";
  return undefined;
}

function withLocatorShapeRule<Schema extends z.ZodType<ElementLocator>>(schema: Schema) {
  return schema.superRefine((locator, context) => {
    const problem = describeLocatorShapeProblem(locator);
    if (problem) context.addIssue({ code: "custom", message: problem });
  });
}

const innermostLocatorSchema = withLocatorShapeRule(z.strictObject(locatorFieldSchemas));
const middleLocatorSchema = withLocatorShapeRule(
  z.strictObject({ ...locatorFieldSchemas, within: innermostLocatorSchema.optional() }),
);

export const elementLocatorSchema = withLocatorShapeRule(
  z.strictObject({ ...locatorFieldSchemas, within: middleLocatorSchema.optional() }),
);

const sameOriginPathSchema = z
  .string()
  .regex(/^\/(?!\/)/, "a path must start with a single / and stay on the app under test");

export function describeProjectRelativeFilePathProblem(filePath: string): string | undefined {
  if (/^[/\\~]|^[A-Za-z]:/.test(filePath)) {
    return "a file path must be relative to the project directory, not absolute";
  }
  if (filePath.split(/[/\\]/).includes("..")) {
    return "a file path must stay inside the project directory, without ..";
  }
  return undefined;
}

const projectRelativeFilePathSchema = z
  .string()
  .min(1)
  .superRefine((filePath, context) => {
    const problem = describeProjectRelativeFilePathProblem(filePath);
    if (problem) context.addIssue({ code: "custom", message: problem });
  });

const fillActionSchema = z
  .strictObject({
    kind: z.literal("fill"),
    locator: elementLocatorSchema,
    value: z.string().optional(),
    secret: z.string().min(1).optional(),
  })
  .superRefine((action, context) => {
    if ((action.value === undefined) === (action.secret === undefined)) {
      context.addIssue({ code: "custom", message: "fill needs exactly one of value or secret" });
    }
  });

export const scriptActionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("navigate"), path: sameOriginPathSchema }),
  z.strictObject({ kind: z.literal("click"), locator: elementLocatorSchema }),
  fillActionSchema,
  z.strictObject({
    kind: z.literal("select"),
    locator: elementLocatorSchema,
    option: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal("check"), locator: elementLocatorSchema }),
  z.strictObject({ kind: z.literal("uncheck"), locator: elementLocatorSchema }),
  z.strictObject({ kind: z.literal("hover"), locator: elementLocatorSchema }),
  z.strictObject({
    kind: z.literal("upload"),
    locator: elementLocatorSchema,
    file: projectRelativeFilePathSchema,
  }),
  z.strictObject({
    kind: z.literal("press"),
    key: z.string().min(1),
    locator: elementLocatorSchema.optional(),
  }),
]);

const expectationNumberSchema = z.number().int().min(1);

export const scriptCheckSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("visible"),
    expectation: expectationNumberSchema,
    locator: elementLocatorSchema,
  }),
  z.strictObject({
    kind: z.literal("hidden"),
    expectation: expectationNumberSchema,
    locator: elementLocatorSchema,
  }),
  z.strictObject({
    kind: z.literal("disabled"),
    expectation: expectationNumberSchema,
    locator: elementLocatorSchema,
  }),
  z.strictObject({
    kind: z.literal("enabled"),
    expectation: expectationNumberSchema,
    locator: elementLocatorSchema,
  }),
  z.strictObject({
    kind: z.literal("count"),
    expectation: expectationNumberSchema,
    locator: elementLocatorSchema,
    count: z.number().int().min(0),
  }),
  z.strictObject({
    kind: z.literal("value"),
    expectation: expectationNumberSchema,
    locator: elementLocatorSchema,
    value: z.string(),
  }),
  z.strictObject({
    kind: z.literal("url"),
    expectation: expectationNumberSchema,
    path: z.string().min(1),
    pathMatch: textMatchModeSchema.optional(),
  }),
]);

export type ScriptAction = z.infer<typeof scriptActionSchema>;
export type ScriptCheck = z.infer<typeof scriptCheckSchema>;
export type ElementStateCheckKind = Extract<ScriptCheck, { kind: "disabled" | "enabled" }>["kind"];
export type ScriptActionWithLocator = Extract<ScriptAction, { locator?: ElementLocator }>;

export const savedStepEntrySchema = z.strictObject({
  stepHash: z.string().regex(/^[0-9a-f]{16}$/),
  stepText: z.string(),
  actions: z.array(scriptActionSchema),
  checks: z.array(scriptCheckSchema),
});

export type SavedStepEntry = Omit<z.infer<typeof savedStepEntrySchema>, "stepHash"> & {
  stepHash: StepHash;
};

export const scriptFileSchema = z.strictObject({
  schemaVersion: z.literal(SCRIPT_FILE_SCHEMA_VERSION),
  steps: z.array(savedStepEntrySchema),
});

export type ScriptFile = {
  schemaVersion: typeof SCRIPT_FILE_SCHEMA_VERSION;
  steps: SavedStepEntry[];
};

export class ScriptFileInvalidError extends Error {
  constructor(scriptPath: string, detail: string) {
    super(`Script file is not valid: ${scriptPath}: ${detail}`);
    this.name = "ScriptFileInvalidError";
  }
}

export function parseScriptFileJson(json: string, scriptPath: string): ScriptFile {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (error) {
    throw new ScriptFileInvalidError(scriptPath, (error as Error).message);
  }
  const parsed = scriptFileSchema.safeParse(raw);
  if (!parsed.success) throw new ScriptFileInvalidError(scriptPath, z.prettifyError(parsed.error));
  return parsed.data as ScriptFile;
}

export function serializeScriptFile(scriptFile: ScriptFile): string {
  return `${JSON.stringify(scriptFileSchema.parse(scriptFile), null, 2)}\n`;
}

export function scriptPathForSpecPath(specPath: string): string {
  return specPath.replace(/\.md$/i, "").concat(".script.json");
}
