import { describe, expect, it } from "vitest";
import {
  findExpectationBindingProblems,
  listExpectationWordsNotChecked,
} from "./expectation-check-binding.ts";
import type { ElementLocator, ScriptCheck } from "./script-file-schema.ts";

function visibleCheck(locator: ElementLocator, expectation = 1): ScriptCheck {
  return { kind: "visible", expectation, locator };
}

function problemsFor(
  expectation: string,
  checks: ScriptCheck[],
  stepText = "Do the thing.",
): string[] {
  return findExpectationBindingProblems({ text: stepText, expectations: [expectation] }, checks);
}

describe("findExpectationBindingProblems", () => {
  it("accepts checks built from the expectation's own words", () => {
    expect(
      problemsFor("a welcome back message for Ada", [
        visibleCheck({ role: "heading", name: "Welcome back, Ada" }),
      ]),
    ).toEqual([]);
    expect(
      problemsFor("a row that contains 1042 and Processing", [
        visibleCheck({
          role: "row",
          containing: ["1042", "Processing"],
          within: { role: "table", name: "Orders" },
        }),
      ]),
    ).toEqual([]);
    expect(
      problemsFor("the basket shows 1 item.", [
        visibleCheck({ role: "status", name: "Basket: 1 item" }),
      ]),
    ).toEqual([]);
  });

  it("rejects a check that looks for what the page shows instead of what was expected", () => {
    const problems = problemsFor("a welcome back message for Bob", [
      visibleCheck({ role: "heading", name: "Welcome back, Ada" }),
    ]);
    expect(problems.join("\n")).toMatch(/"ada" is not in the expectation's own words/);
  });

  it("rejects a check that quietly drops a name or a number", () => {
    expect(
      problemsFor("a welcome back message for Bob", [
        visibleCheck({ role: "heading", name: "Welcome back", nameMatch: "contains" }),
      ]).join("\n"),
    ).toMatch(/no check looks for "bob"/);
    expect(
      problemsFor("the basket shows 2 items", [
        visibleCheck({ role: "status", name: "Basket", nameMatch: "contains" }),
      ]).join("\n"),
    ).toMatch(/no check looks for "2"/);
  });

  it("requires every quoted string verbatim", () => {
    expect(
      problemsFor('a row that contains "Blue mug" and "£8.00"', [
        visibleCheck({ role: "row", containing: ["Blue mug"] }),
      ]).join("\n"),
    ).toMatch(/quoted text "£8.00" does not appear/);
    expect(
      problemsFor('a row that contains "Blue mug" and "£8.00"', [
        visibleCheck({ role: "row", containing: ["Blue mug", "£8.00"] }),
      ]),
    ).toEqual([]);
  });

  it("requires a check for every expectation", () => {
    expect(
      findExpectationBindingProblems(
        { text: "Go.", expectations: ["a Sign in heading", "a Sign in button"] },
        [visibleCheck({ role: "heading", name: "Sign in" }, 1)],
      ).join("\n"),
    ).toMatch(/Expectation 2 .* has no check/);
  });

  it("only lets a check pass on absence when the expectation speaks of absence", () => {
    const hidden: ScriptCheck = {
      kind: "hidden",
      expectation: 1,
      locator: { role: "row", containing: ["1042"] },
    };
    expect(problemsFor("the row for order 1042 is shown", [hidden]).join("\n")).toMatch(/absent/);
    expect(problemsFor("the row for order 1042 is gone", [hidden])).toEqual([]);
  });

  it("rejects a check with no text unless the expectation names that kind of element", () => {
    expect(
      problemsFor("the sign in worked", [visibleCheck({ role: "paragraph" })]).join("\n"),
    ).toMatch(/would pass whatever the page says/);
    expect(problemsFor("an error message", [visibleCheck({ role: "alert" })])).toEqual([]);
  });

  it("accepts number words for digits", () => {
    expect(
      problemsFor("the basket shows one item", [
        visibleCheck({ role: "status", name: "Basket: 1 item" }),
      ]),
    ).toEqual([]);
  });

  it("lets a check use words from the step itself", () => {
    const hidden: ScriptCheck = {
      kind: "hidden",
      expectation: 1,
      locator: { role: "button", name: "Add to basket" },
    };
    expect(problemsFor("the button is gone", [hidden], 'Click "Add to basket".')).toEqual([]);
  });
});

describe("listExpectationWordsNotChecked", () => {
  it("names the claims a weak check leaves out", () => {
    expect(
      listExpectationWordsNotChecked("an error saying the password is wrong", [
        visibleCheck({ role: "alert" }),
      ]),
    ).toEqual(["password", "wrong"]);
  });

  it("is empty when the check covers the expectation", () => {
    expect(
      listExpectationWordsNotChecked("a message saying order 1042 was cancelled", [
        visibleCheck({ role: "status", name: "Order 1042 was cancelled", nameMatch: "contains" }),
      ]),
    ).toEqual([]);
  });
});
