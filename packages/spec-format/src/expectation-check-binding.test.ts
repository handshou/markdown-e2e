import { describe, expect, it } from "vitest";
import {
  findExpectationBindingProblems,
  listExpectationWordsNotChecked,
  readElementStatesExpectationClaims,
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

const placeOrderButton: ElementLocator = { role: "button", name: "Place order" };

function elementStateCheck(kind: "disabled" | "enabled", locator = placeOrderButton): ScriptCheck {
  return { kind, expectation: 1, locator };
}

describe("readElementStatesExpectationClaims", () => {
  it.each([
    'the button "Place order" is disabled',
    'the button "Place order" is greyed out',
    'the button "Place order" is grayed out',
    'the button "Place order" is inactive',
    'the button "Place order" cannot be clicked',
    'the button "Place order" can not be clicked',
    `the button "Place order" can't be clicked`,
    'the button "Place order" can’t be clicked',
    'the button "Place order" is unclickable',
    'the button "Place order" is un-clickable',
    'the button "Place order" is non-clickable',
    'the button "Place order" is not clickable',
    'the button "Place order" is not enabled',
    `the button "Place order" isn't enabled`,
    'the button "Place order" is not yet enabled',
    'the button "Place order" is still not active',
    'the button "Place order" is no longer enabled',
    'the button "Place order" is never enabled',
    'the button "Place order" is disabled, not enabled',
    'the basket shows 1 item and the button "Place order" is disabled',
    'no error is shown, and the button "Place order" is disabled',
  ])("reads %j as disabled", (expectation) => {
    expect(readElementStatesExpectationClaims(expectation)).toEqual({
      states: ["disabled"],
      wordsWithUnclearNegation: [],
    });
  });

  it.each([
    'the button "Place order" is enabled',
    'the button "Place order" is active',
    'the button "Place order" is clickable',
    'the button "Place order" can be clicked',
    'the button "Place order" can now be clicked',
    'the button "Place order" is not disabled',
    `the button "Place order" isn't disabled`,
    'the button "Place order" is no longer disabled',
    'the button "Place order" is no longer greyed out',
    'the button "Place order" is not inactive',
    'the button "Place order" is enabled, not greyed out',
    'no error is shown and the button "Place order" is enabled',
  ])("reads %j as enabled", (expectation) => {
    expect(readElementStatesExpectationClaims(expectation)).toEqual({
      states: ["enabled"],
      wordsWithUnclearNegation: [],
    });
  });

  it.each([
    "the heading Blue mug",
    "a row that contains 1042 and Processing",
    'a message saying "Your account is disabled"',
    "the Active tab is shown",
    "the link was clicked",
    "the row for order 1042 is gone",
    "the in-store pickup option is shown",
  ])("reads no element state in %j", (expectation) => {
    expect(readElementStatesExpectationClaims(expectation)).toEqual({
      states: [],
      wordsWithUnclearNegation: [],
    });
  });

  it.each([
    ["the button that was not there before is enabled", ["enabled"]],
    ['the button "Place order" is not at all enabled', ["enabled"]],
    ['the button "Place order" is not hidden or disabled', ["disabled"]],
  ])("does not guess when a negation is not next to the word, as in %j", (expectation, words) => {
    expect(readElementStatesExpectationClaims(expectation)).toEqual({
      states: [],
      wordsWithUnclearNegation: words,
    });
  });
});

describe("findExpectationBindingProblems for disabled and enabled elements", () => {
  it("accepts the check that says what the expectation says", () => {
    expect(
      problemsFor('the button "Place order" is disabled.', [elementStateCheck("disabled")]),
    ).toEqual([]);
    expect(
      problemsFor('the button "Place order" is enabled.', [elementStateCheck("enabled")]),
    ).toEqual([]);
    expect(
      problemsFor('the button "Place order" is no longer disabled.', [
        elementStateCheck("enabled"),
      ]),
    ).toEqual([]);
    expect(
      problemsFor('the button "Place order" cannot be clicked.', [elementStateCheck("disabled")]),
    ).toEqual([]);
  });

  it.each([
    ['the button "Place order" is disabled.', "disabled"],
    ['the button "Place order" is greyed out.', "disabled"],
    ['the button "Place order" is inactive.', "disabled"],
    ['the button "Place order" cannot be clicked.', "disabled"],
    ['the button "Place order" is not enabled.', "disabled"],
    ['the button "Place order" is enabled.', "enabled"],
    ['the button "Place order" is active.', "enabled"],
    ['the button "Place order" is clickable.', "enabled"],
    ['the button "Place order" can be clicked.', "enabled"],
    ['the button "Place order" is no longer disabled.', "enabled"],
  ])("refuses a visible check for %j and names the kind needed", (expectation, neededKind) => {
    const problems = problemsFor(expectation, [visibleCheck(placeOrderButton)]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`it needs a check of kind "${neededKind}"`);
  });

  it("refuses a hidden check, a count check and a value check in its place too", () => {
    const expectation = 'the button "Place order" is not enabled.';
    const weakerChecks: ScriptCheck[] = [
      { kind: "hidden", expectation: 1, locator: placeOrderButton },
      { kind: "count", expectation: 1, locator: placeOrderButton, count: 1 },
      { kind: "value", expectation: 1, locator: placeOrderButton, value: "" },
    ];
    for (const check of weakerChecks) {
      expect(problemsFor(expectation, [check]).join("\n")).toMatch(
        /needs a check of kind "disabled"/,
      );
    }
  });

  it.each([
    ['the button "Place order" is disabled.', "enabled"],
    ['the button "Place order" is not enabled.', "enabled"],
    ['the button "Place order" cannot be clicked.', "enabled"],
    ['the button "Place order" is enabled.', "disabled"],
    ['the button "Place order" is no longer disabled.', "disabled"],
    ['the button "Place order" is not greyed out.', "disabled"],
  ] as const)("never accepts the opposite kind for %j", (expectation, oppositeKind) => {
    const problems = problemsFor(expectation, [elementStateCheck(oppositeKind)]).join("\n");
    expect(problems).toMatch(/needs a check of kind/);
    expect(problems).toMatch(new RegExp(`does not say that anything is ${oppositeKind}`));
  });

  it("allows disabled and enabled only when the expectation says so", () => {
    expect(
      problemsFor('the button "Place order".', [elementStateCheck("disabled")]).join("\n"),
    ).toMatch(/the expectation does not say that anything is disabled/);
    expect(
      problemsFor('the button "Place order" is shown.', [elementStateCheck("enabled")]).join("\n"),
    ).toMatch(/the expectation does not say that anything is enabled/);
    expect(
      problemsFor('a message saying "Your account is disabled"', [
        {
          kind: "disabled",
          expectation: 1,
          locator: { role: "status", containing: ["Your account is disabled"] },
        },
      ]).join("\n"),
    ).toMatch(/the expectation does not say that anything is disabled/);
  });

  it("refuses every check when it cannot tell which state a negation asks for", () => {
    const expectation = 'the button "Place order" is not at all enabled.';
    for (const check of [
      visibleCheck(placeOrderButton),
      elementStateCheck("enabled"),
      elementStateCheck("disabled"),
    ]) {
      expect(problemsFor(expectation, [check]).join("\n")).toMatch(
        /not clear whether an element should be enabled or disabled/,
      );
    }
  });

  it("refuses a state check on a different element from the one the expectation quotes", () => {
    expect(
      problemsFor(
        'the button "Place order" is disabled.',
        [elementStateCheck("disabled", { role: "button", name: "Add to basket" })],
        'Click "Add to basket".',
      ).join("\n"),
    ).toMatch(/must find its element by a text the expectation quotes/);
  });

  it("needs both kinds when the expectation states both", () => {
    const expectation = 'the button "Place order" is enabled and the button "Remove" is disabled.';
    const removeDisabled = elementStateCheck("disabled", { role: "button", name: "Remove" });
    expect(problemsFor(expectation, [elementStateCheck("enabled"), removeDisabled])).toEqual([]);
    expect(problemsFor(expectation, [elementStateCheck("enabled")]).join("\n")).toMatch(
      /needs a check of kind "disabled"/,
    );
  });

  it("does not note the state words as left unchecked", () => {
    expect(
      listExpectationWordsNotChecked('the button "Place order" is greyed out', [
        elementStateCheck("disabled"),
      ]),
    ).toEqual([]);
    expect(
      listExpectationWordsNotChecked('the button "Place order" cannot be clicked', [
        elementStateCheck("disabled"),
      ]),
    ).toEqual([]);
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
