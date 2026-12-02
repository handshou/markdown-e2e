import { describe, expect, it } from "vitest";
import { parseMarkdownSpec, SpecFormatError } from "./markdown-spec-parser.ts";

const basketSpec = `---
app: shop
---
# Add a product to the basket

Some context a teammate wrote for other people.

1. Open the product list and click "Blue mug".
   - Expect: the heading "Blue mug".
2. Click "Add to basket".
   - Expect: the basket shows 1 item.
   - Expect: a row that contains "Blue mug"
     and "£8.00".
`;

describe("parseMarkdownSpec", () => {
  it("reads the app, the title, the steps and their expectations", () => {
    const spec = parseMarkdownSpec(basketSpec);
    expect(spec.app).toBe("shop");
    expect(spec.title).toBe("Add a product to the basket");
    expect(spec.steps.map((step) => [step.number, step.text, step.expectations])).toEqual([
      [1, 'Open the product list and click "Blue mug".', ['the heading "Blue mug".']],
      [
        2,
        'Click "Add to basket".',
        ["the basket shows 1 item.", 'a row that contains "Blue mug" and "£8.00".'],
      ],
    ]);
  });

  it("gives an edited step a new hash and leaves the other step hashes alone", () => {
    const before = parseMarkdownSpec(basketSpec);
    const after = parseMarkdownSpec(
      basketSpec.replace("the basket shows 1 item", "1 item in the basket"),
    );
    expect(after.steps[0]?.stepHash).toBe(before.steps[0]?.stepHash);
    expect(after.steps[1]?.stepHash).not.toBe(before.steps[1]?.stepHash);
  });

  it("keeps a step hash stable when only layout changes", () => {
    const reflowed = basketSpec
      .replace(
        '1. Open the product list and click "Blue mug".',
        '1. Open the product list\n   and click "Blue mug".',
      )
      .replace("   - Expect: the heading", "\n   * expect:   the heading");
    expect(parseMarkdownSpec(reflowed).steps.map((step) => step.stepHash)).toEqual(
      parseMarkdownSpec(basketSpec).steps.map((step) => step.stepHash),
    );
  });

  it("numbers steps by position, whatever the author typed", () => {
    const spec = parseMarkdownSpec("---\napp: shop\n---\n1. One\n1. Two\n7) Three\n");
    expect(spec.steps.map((step) => step.number)).toEqual([1, 2, 3]);
  });

  it("treats a plain bullet under a step as part of the step", () => {
    const spec = parseMarkdownSpec(
      "---\napp: shop\n---\n1. Fill in the form\n   - use the test user\n   - Expect: a welcome\n",
    );
    expect(spec.steps[0]?.text).toBe("Fill in the form use the test user");
    expect(spec.steps[0]?.expectations).toEqual(["a welcome"]);
  });

  it("ignores numbered lines inside a code fence", () => {
    const spec = parseMarkdownSpec("---\napp: shop\n---\n```\n1. not a step\n```\n1. A step\n");
    expect(spec.steps).toHaveLength(1);
  });

  it("rejects a spec with no app or no steps, naming the line", () => {
    expect(() => parseMarkdownSpec("# Title\n1. Step\n")).toThrow(SpecFormatError);
    expect(() => parseMarkdownSpec("---\napp: shop\n---\n# Only a title\n")).toThrow(
      /no numbered steps/,
    );
    expect(() => parseMarkdownSpec("---\napp: shop\n---\n1. Step\n   - Expect:\n")).toThrow(
      /line 4/,
    );
  });
});
