import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findExpectationBindingProblems } from "./expectation-check-binding.ts";
import { parseMarkdownSpec } from "./markdown-spec-parser.ts";
import { parseScriptFileJson, scriptPathForSpecPath } from "./script-file-schema.ts";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const exampleSpecsDirectory = join(repositoryRoot, "examples/specs");

const exampleSpecPaths = readdirSync(exampleSpecsDirectory, { recursive: true, encoding: "utf8" })
  .filter((relativePath) => relativePath.endsWith(".md"))
  .map((relativePath) => join(exampleSpecsDirectory, relativePath));

describe("example specs", () => {
  it("finds the example specs", () => {
    expect(exampleSpecPaths.length).toBeGreaterThanOrEqual(3);
  });

  it.each(exampleSpecPaths)("parses %s", (specPath) => {
    const spec = parseMarkdownSpec(readFileSync(specPath, "utf8"));
    expect(spec.app).toBe("shop");
    expect(spec.steps.length).toBeGreaterThan(0);
    expect(spec.steps.every((step) => step.expectations.length > 0)).toBe(true);
  });

  it.each(exampleSpecPaths)("has a committed script entry for every step of %s", (specPath) => {
    const spec = parseMarkdownSpec(readFileSync(specPath, "utf8"));
    const scriptPath = scriptPathForSpecPath(specPath);
    const scriptFile = parseScriptFileJson(readFileSync(scriptPath, "utf8"), scriptPath);
    expect(scriptFile.steps.map((entry) => entry.stepHash)).toEqual(
      spec.steps.map((step) => step.stepHash),
    );
    for (const [index, step] of spec.steps.entries()) {
      expect(findExpectationBindingProblems(step, scriptFile.steps[index]?.checks ?? [])).toEqual(
        [],
      );
    }
  });

  it("parses the spec example in the design document", () => {
    const design = readFileSync(join(repositoryRoot, "docs/design.md"), "utf8");
    const example = /```markdown\n([\s\S]*?)```/.exec(design)?.[1] ?? "";
    expect(parseMarkdownSpec(example).steps).toHaveLength(2);
  });

  it("parses the prerequisites example in the design document", () => {
    const design = readFileSync(join(repositoryRoot, "docs/design.md"), "utf8");
    const example = /```markdown\n((?:(?!```)[\s\S])*## Prerequisites[\s\S]*?)```/.exec(
      design,
    )?.[1];
    expect(parseMarkdownSpec(example ?? "").prerequisites).toEqual([
      expect.objectContaining({ id: "new-checkout-flag", neededFromStep: 3 }),
      expect.objectContaining({ id: "seeded-order", neededFromStep: 1 }),
    ]);
  });

  it("names only prerequisites the example project config defines", () => {
    const config = JSON.parse(
      readFileSync(join(repositoryRoot, "examples/markdown-e2e.config.json"), "utf8"),
    ) as { prerequisites: Record<string, unknown> };
    const namedIds = exampleSpecPaths.flatMap((specPath) =>
      parseMarkdownSpec(readFileSync(specPath, "utf8")).prerequisites.map(
        (prerequisite) => prerequisite.id,
      ),
    );
    expect(namedIds).toEqual(["gift-wrap-switched-on"]);
    expect(Object.keys(config.prerequisites)).toEqual(expect.arrayContaining(namedIds));
  });
});
