import type { SpecStep } from "./markdown-spec-parser.ts";
import type { ElementLocator, ScriptCheck } from "./script-file-schema.ts";
import {
  extractQuotedStrings,
  isNumericSpecToken,
  numberWordToDigits,
  tokenizeSpecWords,
} from "./spec-word-tokens.ts";

const NEGATION_WORDS = new Set([
  "no",
  "not",
  "isn",
  "aren",
  "doesn",
  "don",
  "never",
  "none",
  "zero",
  "0",
  "gone",
  "without",
  "longer",
  "hidden",
  "removed",
  "disappears",
  "disappeared",
  "disappear",
  "closed",
  "closes",
  "empty",
  "nothing",
]);

const EXPECTATION_WORDS_BY_ROLE: Record<string, readonly string[]> = {
  alert: ["alert", "error", "errors", "warning"],
  alertdialog: ["alert", "dialog", "popup", "modal"],
  dialog: ["dialog", "popup", "modal", "window"],
  status: ["status", "message", "notice", "confirmation"],
  heading: ["heading", "title", "header"],
  button: ["button"],
  link: ["link"],
  table: ["table"],
  row: ["row", "rows", "line"],
  list: ["list"],
  listitem: ["item", "items", "entry"],
  menu: ["menu"],
  menuitem: ["option", "item"],
  textbox: ["field", "box", "input", "textbox"],
  checkbox: ["checkbox", "tickbox"],
  img: ["image", "picture", "photo", "logo", "icon"],
  form: ["form"],
  navigation: ["navigation", "nav"],
  progressbar: ["progress", "loading", "spinner"],
  tab: ["tab"],
};

const WORDS_THAT_DESCRIBE_RATHER_THAN_CLAIM = new Set([
  ..."a an the this that these those there here it its i we you your my our their".split(" "),
  ..."is are was were be been being am has have had do does did can will should would".split(" "),
  ..."and or but of to in on at for from by with as into than then so if".split(" "),
  ..."now still again also just only new s t".split(" "),
  ..."see sees seen show shows shown showing say says saying said display displays displayed".split(
    " ",
  ),
  ..."appear appears appeared contain contains containing include includes read reads tell tells told".split(
    " ",
  ),
  ..."visible present called named labelled labeled titled text page screen".split(" "),
  ...Object.values(EXPECTATION_WORDS_BY_ROLE).flat(),
  ...NEGATION_WORDS,
]);

function stemSpecWord(token: string): string {
  if (token.length <= 4 || isNumericSpecToken(token)) return token;
  return token.replace(/(?:ing|ed|es|s)$/, "");
}

function withDigitsForNumberWords(tokens: readonly string[]): Set<string> {
  const expanded = new Set(tokens);
  for (const token of tokens) {
    const digits = numberWordToDigits(token);
    if (digits) expanded.add(digits);
  }
  return expanded;
}

function listLocatorClaimTexts(locator: ElementLocator): string[] {
  return [locator.name, locator.text, ...(locator.containing ?? [])].filter(
    (text): text is string => text !== undefined,
  );
}

function listEnclosingLocatorTexts(locator: ElementLocator): string[] {
  if (!locator.within) return [];
  return [...listLocatorClaimTexts(locator.within), ...listEnclosingLocatorTexts(locator.within)];
}

function listCheckEnclosingTexts(check: ScriptCheck): string[] {
  return check.kind === "url" ? [] : listEnclosingLocatorTexts(check.locator);
}

function listCheckClaimTexts(check: ScriptCheck): string[] {
  switch (check.kind) {
    case "url":
      return [check.path];
    case "value":
      return [...listLocatorClaimTexts(check.locator), check.value];
    case "count":
      return [...listLocatorClaimTexts(check.locator), String(check.count)];
    default:
      return listLocatorClaimTexts(check.locator);
  }
}

function isAbsenceCheck(check: ScriptCheck): boolean {
  return check.kind === "hidden" || (check.kind === "count" && check.count === 0);
}

function findCapitalisedWordsAfterSentenceStart(expectation: string): string[] {
  const found: string[] = [];
  for (const sentence of expectation.split(/[.!?:]\s+/)) {
    const words = sentence.match(/[\p{L}\p{N}]+/gu) ?? [];
    for (const word of words.slice(1)) {
      if (word !== "I" && /^\p{Lu}/u.test(word)) found.push(word.toLowerCase());
    }
  }
  return found;
}

export function listWordsExpectationMustShow(expectation: string): string[] {
  const tokens = tokenizeSpecWords(expectation);
  const numeric = tokens.filter(isNumericSpecToken);
  const numberWords = tokens.flatMap((token) => {
    const digits = numberWordToDigits(token);
    return digits && !NEGATION_WORDS.has(token) ? [digits] : [];
  });
  return [
    ...new Set([
      ...numeric,
      ...numberWords,
      ...findCapitalisedWordsAfterSentenceStart(expectation),
    ]),
  ];
}

function describeRoleOnlyProblem(
  check: ScriptCheck,
  expectationTokens: Set<string>,
): string | undefined {
  if (check.kind === "url") return undefined;
  if (listLocatorClaimTexts(check.locator).length > 0) return undefined;
  if (check.kind === "value" || (check.kind === "count" && check.count > 0)) return undefined;
  const role = check.locator.role;
  const roleWords = role ? [role, ...(EXPECTATION_WORDS_BY_ROLE[role] ?? [])] : [];
  if (roleWords.some((word) => expectationTokens.has(word))) return undefined;
  return "the check names no text from the expectation, so it would pass whatever the page says";
}

export function findExpectationBindingProblems(
  step: Pick<SpecStep, "text" | "expectations">,
  checks: readonly ScriptCheck[],
): string[] {
  const problems: string[] = [];
  const stepTokens = tokenizeSpecWords(step.text);

  step.expectations.forEach((expectation, index) => {
    const expectationNumber = index + 1;
    const label = `Expectation ${expectationNumber} ("${expectation}")`;
    const ownChecks = checks.filter((check) => check.expectation === expectationNumber);
    if (ownChecks.length === 0) {
      problems.push(`${label} has no check.`);
      return;
    }

    const expectationTokens = withDigitsForNumberWords(tokenizeSpecWords(expectation));
    const allowedTokens = new Set([...expectationTokens, ...stepTokens]);
    const expectsAbsence = [...expectationTokens].some((token) => NEGATION_WORDS.has(token));

    for (const check of ownChecks) {
      const groundedTexts = isAbsenceCheck(check)
        ? [...listCheckClaimTexts(check), ...listCheckEnclosingTexts(check)]
        : listCheckClaimTexts(check);
      for (const text of groundedTexts) {
        const foreign = tokenizeSpecWords(text).filter((token) => !allowedTokens.has(token));
        if (foreign.length > 0) {
          problems.push(
            `${label}: the check uses "${text}", but ${foreign.map((word) => `"${word}"`).join(", ")} is not in the expectation's own words. A check may only look for text the expectation states.`,
          );
        }
      }
      if (isAbsenceCheck(check) && !expectsAbsence) {
        problems.push(
          `${label}: the check passes when something is absent, but the expectation does not say anything should be absent.`,
        );
      }
      const roleOnlyProblem = describeRoleOnlyProblem(check, expectationTokens);
      if (roleOnlyProblem) problems.push(`${label}: ${roleOnlyProblem}.`);
    }

    const claimTexts = ownChecks.flatMap(listCheckClaimTexts);
    for (const quoted of extractQuotedStrings(expectation)) {
      if (!claimTexts.some((text) => text.includes(quoted))) {
        problems.push(`${label}: the quoted text "${quoted}" does not appear in any check for it.`);
      }
    }

    const coveringTokens = new Set(
      ownChecks.flatMap((check) =>
        [...listCheckClaimTexts(check), ...listCheckEnclosingTexts(check)].flatMap(
          tokenizeSpecWords,
        ),
      ),
    );
    const missing = listWordsExpectationMustShow(expectation).filter(
      (word) => !coveringTokens.has(word),
    );
    if (missing.length > 0) {
      problems.push(
        `${label}: no check looks for ${missing.map((word) => `"${word}"`).join(", ")}. Numbers and capitalised words in an expectation must each appear in a check.`,
      );
    }
  });

  for (const check of checks) {
    if (check.expectation > step.expectations.length) {
      problems.push(
        `A check refers to expectation ${check.expectation}, but the step has ${step.expectations.length}.`,
      );
    }
  }
  return problems;
}

export function listExpectationWordsNotChecked(
  expectation: string,
  checksForExpectation: readonly ScriptCheck[],
): string[] {
  const coveringStems = new Set(
    checksForExpectation.flatMap((check) => {
      const texts = [...listCheckClaimTexts(check), ...listCheckEnclosingTexts(check)];
      return texts.flatMap(tokenizeSpecWords).map(stemSpecWord);
    }),
  );
  const unchecked = tokenizeSpecWords(expectation).filter(
    (token) =>
      !WORDS_THAT_DESCRIBE_RATHER_THAN_CLAIM.has(token) && !coveringStems.has(stemSpecWord(token)),
  );
  return [...new Set(unchecked)];
}

export function listCheckClaimWords(checks: readonly ScriptCheck[]): Set<string> {
  return new Set(checks.flatMap(listCheckClaimTexts).flatMap(tokenizeSpecWords));
}
