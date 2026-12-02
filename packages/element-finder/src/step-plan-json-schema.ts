import {
  type ElementLocator,
  elementLocatorSchema,
  scriptActionSchema,
  scriptCheckSchema,
} from "@markdown-e2e/spec-format";
import { z } from "zod";
import type { FinderProposal, StepPlanProposal } from "./element-finder-interface.ts";

const locatorProperties = {
  role: { type: "string", description: "ARIA role, exactly as the snapshot names it" },
  name: { type: "string", description: "Accessible name: the quoted text right after the role" },
  nameMatch: { type: "string", enum: ["exact", "contains"] },
  text: { type: "string", description: "Visible text, when the element has no useful role" },
  textMatch: { type: "string", enum: ["exact", "contains"] },
  containing: {
    type: "array",
    items: { type: "string" },
    description: "Whole words or phrases the element's text must contain",
  },
  ordinal: { type: "integer", description: "1 for the first match, -1 for the last" },
};

const enclosingLocatorJsonSchema = {
  type: "object",
  properties: locatorProperties,
  additionalProperties: false,
};

const locatorJsonSchema = {
  type: "object",
  properties: { ...locatorProperties, within: enclosingLocatorJsonSchema },
  additionalProperties: false,
};

export const STEP_PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: [
              "navigate",
              "click",
              "fill",
              "select",
              "check",
              "uncheck",
              "hover",
              "press",
              "upload",
            ],
          },
          locator: locatorJsonSchema,
          path: { type: "string", description: "navigate only: a path starting with /" },
          value: { type: "string", description: "fill only: literal text taken from the step" },
          secret: { type: "string", description: "fill only: the NAME of an available secret" },
          option: { type: "string", description: "select only: the option's label" },
          key: { type: "string", description: "press only: a key such as Enter" },
          file: {
            type: "string",
            description: "upload only: the file path exactly as the step writes it",
          },
        },
        required: ["kind"],
        additionalProperties: false,
      },
    },
    needsAnotherLook: { type: "boolean" },
    checks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["visible", "hidden", "disabled", "enabled", "count", "value", "url"],
          },
          expectation: { type: "integer", description: "Which expectation, counting from 1" },
          locator: locatorJsonSchema,
          count: { type: "integer" },
          value: { type: "string" },
          path: { type: "string" },
          pathMatch: { type: "string", enum: ["exact", "contains"] },
        },
        required: ["kind", "expectation"],
        additionalProperties: false,
      },
    },
  },
  required: ["actions", "needsAnotherLook", "checks"],
  additionalProperties: false,
} as const;

export const ACTION_ELEMENT_JSON_SCHEMA = {
  type: "object",
  properties: { locator: locatorJsonSchema },
  required: ["locator"],
  additionalProperties: false,
} as const;

function dropEmptyAndDefaultFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropEmptyAndDefaultFields);
  if (value === null || typeof value !== "object") return value;
  const kept: Record<string, unknown> = {};
  for (const [key, fieldValue] of Object.entries(value)) {
    if (fieldValue === null || fieldValue === undefined) continue;
    if (
      (key === "nameMatch" || key === "textMatch" || key === "pathMatch") &&
      fieldValue === "exact"
    ) {
      continue;
    }
    if (Array.isArray(fieldValue) && fieldValue.length === 0 && key === "containing") continue;
    if (
      key === "within" &&
      typeof fieldValue === "object" &&
      Object.keys(fieldValue).length === 0
    ) {
      continue;
    }
    kept[key] = dropEmptyAndDefaultFields(fieldValue);
  }
  return kept;
}

const stepPlanOutputSchema = z.strictObject({
  actions: z.array(scriptActionSchema),
  needsAnotherLook: z.boolean(),
  checks: z.array(scriptCheckSchema),
});

const actionElementOutputSchema = z.strictObject({ locator: elementLocatorSchema });

function listSchemaProblems(error: z.ZodError): string[] {
  return error.issues.map(
    (issue) =>
      `The reply did not fit the format at ${issue.path.join(".") || "the top level"}: ${issue.message}`,
  );
}

export function parseStepPlanOutput(output: unknown): FinderProposal<StepPlanProposal> {
  const parsed = stepPlanOutputSchema.safeParse(dropEmptyAndDefaultFields(output));
  if (!parsed.success) return { usable: false, problems: listSchemaProblems(parsed.error) };
  return { usable: true, proposal: parsed.data };
}

export function parseActionElementOutput(output: unknown): FinderProposal<ElementLocator> {
  const parsed = actionElementOutputSchema.safeParse(dropEmptyAndDefaultFields(output));
  if (!parsed.success) return { usable: false, problems: listSchemaProblems(parsed.error) };
  return { usable: true, proposal: parsed.data.locator };
}
