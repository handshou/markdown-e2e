import type { SpecStep } from "./markdown-spec-parser.ts";
import type { ElementLocator, ElementStateCheckKind, ScriptCheck } from "./script-file-schema.ts";
import {
  extractQuotedStrings,
  isNumericSpecToken,
  numberWordToDigits,
  removeQuotedStrings,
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

const WORDS_THAT_SAY_DISABLED = new Set([
  "disabled",
  "inactive",
  "greyed",
  "grayed",
  "unclickable",
]);
const WORDS_THAT_SAY_ENABLED = new Set(["enabled", "active", "clickable"]);
const WORD_THAT_SAYS_ENABLED_AFTER_BE = "clicked";
const WORDS_THAT_NEGATE_AN_ELEMENT_STATE = new Set([
  "not",
  "no",
  "never",
  "cannot",
  "t",
  "neither",
  "nor",
  "without",
]);
const WORDS_SKIPPED_BETWEEN_NEGATION_AND_ELEMENT_STATE = new Set([
  "longer",
  "yet",
  "be",
  "being",
  "currently",
  "now",
  "still",
]);
const WORDS_THAT_START_A_NEW_CLAUSE = new Set(["and", "but"]);
const WORD_TAKEN_AS_LITERAL_TEXT = "";
const NEGATING_PREFIX_WITH_HYPHEN = /(?<![\p{L}\p{N}])(?:un|non)-(?=\p{L})/giu;

const OPPOSITE_ELEMENT_STATE: Record<ElementStateCheckKind, ElementStateCheckKind> = {
  disabled: "enabled",
  enabled: "disabled",
};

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
  ...WORDS_THAT_SAY_DISABLED,
  ...WORDS_THAT_SAY_ENABLED,
  ...WORDS_THAT_NEGATE_AN_ELEMENT_STATE,
  WORD_THAT_SAYS_ENABLED_AFTER_BE,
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

function isElementStateCheck(
  check: ScriptCheck,
): check is Extract<ScriptCheck, { kind: ElementStateCheckKind }> {
  return check.kind === "disabled" || check.kind === "enabled";
}

function splitIntoClausesThatMayClaimAnElementState(expectation: string): string[][] {
  const clauses: string[][] = [];
  const withoutLiteralText = removeQuotedStrings(expectation).replace(
    NEGATING_PREFIX_WITH_HYPHEN,
    "not ",
  );
  for (const sentence of withoutLiteralText.split(/[.!?:]\s+/)) {
    let sentenceHasWord = false;
    for (const phrase of sentence.split(/[,;]/)) {
      let clause: string[] = [];
      for (const word of phrase.match(/[\p{L}\p{N}]+/gu) ?? []) {
        const token =
          sentenceHasWord && /^\p{Lu}/u.test(word)
            ? WORD_TAKEN_AS_LITERAL_TEXT
            : word.toLowerCase();
        sentenceHasWord = true;
        if (WORDS_THAT_START_A_NEW_CLAUSE.has(token)) {
          clauses.push(clause);
          clause = [];
        } else {
          clause.push(token);
        }
      }
      clauses.push(clause);
    }
  }
  return clauses;
}

function readElementStateWord(
  clause: readonly string[],
  index: number,
): ElementStateCheckKind | undefined {
  const token = clause[index] as string;
  if (WORDS_THAT_SAY_DISABLED.has(token)) return "disabled";
  if (WORDS_THAT_SAY_ENABLED.has(token)) return "enabled";
  if (token === WORD_THAT_SAYS_ENABLED_AFTER_BE && clause[index - 1] === "be") return "enabled";
  return undefined;
}

function readNegationOfElementStateWord(
  clause: readonly string[],
  stateWordIndex: number,
): "negated" | "plain" | "unclear" {
  const wordsBefore = clause.slice(0, stateWordIndex);
  for (const token of wordsBefore.toReversed()) {
    if (WORDS_THAT_NEGATE_AN_ELEMENT_STATE.has(token)) return "negated";
    if (!WORDS_SKIPPED_BETWEEN_NEGATION_AND_ELEMENT_STATE.has(token)) break;
  }
  return wordsBefore.some((token) => WORDS_THAT_NEGATE_AN_ELEMENT_STATE.has(token))
    ? "unclear"
    : "plain";
}

export type ElementStateClaims = {
  states: ElementStateCheckKind[];
  wordsWithUnclearNegation: string[];
};

export function readElementStatesExpectationClaims(expectation: string): ElementStateClaims {
  const states = new Set<ElementStateCheckKind>();
  const wordsWithUnclearNegation = new Set<string>();
  for (const clause of splitIntoClausesThatMayClaimAnElementState(expectation)) {
    for (const [index, token] of clause.entries()) {
      const stated = readElementStateWord(clause, index);
      if (!stated) continue;
      const negation = readNegationOfElementStateWord(clause, index);
      if (negation === "unclear") wordsWithUnclearNegation.add(token);
      else states.add(negation === "negated" ? OPPOSITE_ELEMENT_STATE[stated] : stated);
    }
  }
  return { states: [...states], wordsWithUnclearNegation: [...wordsWithUnclearNegation] };
}

function listElementStateBindingProblems(
  expectation: string,
  ownChecks: readonly ScriptCheck[],
): string[] {
  const claims = readElementStatesExpectationClaims(expectation);
  if (claims.wordsWithUnclearNegation.length > 0) {
    return [
      `the expectation uses ${claims.wordsWithUnclearNegation.map((word) => `"${word}"`).join(", ")} after a negation that is not next to it, so it is not clear whether an element should be enabled or disabled. Reword the expectation to say "is enabled" or "is disabled"`,
    ];
  }
  const quotedTexts = extractQuotedStrings(expectation);
  const wordsThatMustShow = listWordsExpectationMustShow(expectation);
  const problems: string[] = [];
  for (const state of claims.states) {
    if (!ownChecks.some((check) => check.kind === state)) {
      problems.push(
        `the expectation says an element is ${state}, so it needs a check of kind "${state}". The other kinds of check pass whether or not the element is ${state}`,
      );
    }
  }
  for (const check of ownChecks.filter(isElementStateCheck)) {
    if (!claims.states.includes(check.kind)) {
      problems.push(
        `the check passes only when an element is ${check.kind}, but the expectation does not say that anything is ${check.kind}`,
      );
    }
    const checkTexts = [...listCheckClaimTexts(check), ...listCheckEnclosingTexts(check)];
    const checkTokens = new Set(checkTexts.flatMap(tokenizeSpecWords));
    const namesElementFromExpectation =
      quotedTexts.length > 0
        ? quotedTexts.some((quoted) => checkTexts.some((text) => text.includes(quoted)))
        : wordsThatMustShow.length === 0 || wordsThatMustShow.some((word) => checkTokens.has(word));
    if (!namesElementFromExpectation) {
      problems.push(
        `the "${check.kind}" check must find its element by a text the expectation quotes, or by a number or capitalised word it states`,
      );
    }
  }
  return problems;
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
    for (const stateProblem of listElementStateBindingProblems(expectation, ownChecks)) {
      problems.push(`${label}: ${stateProblem}.`);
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
    (token, index, tokens) =>
      !WORDS_THAT_DESCRIBE_RATHER_THAN_CLAIM.has(token) &&
      !coveringStems.has(stemSpecWord(token)) &&
      !(token === "out" && WORDS_THAT_SAY_DISABLED.has(tokens[index - 1] ?? "")),
  );
  return [...new Set(unchecked)];
}

export function listCheckClaimWords(checks: readonly ScriptCheck[]): Set<string> {
  return new Set(checks.flatMap(listCheckClaimTexts).flatMap(tokenizeSpecWords));
}
