const QUOTED_STRING = /"([^"\n]+)"|“([^”\n]+)”/g;
const WORD_TOKEN = /\p{Sc}?[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu;

const DIGITS_BY_NUMBER_WORD: Record<string, string> = {
  no: "0",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
};

export function extractQuotedStrings(text: string): string[] {
  return [...text.matchAll(QUOTED_STRING)].map((match) => match[1] ?? match[2] ?? "");
}

export function removeQuotedStrings(text: string): string {
  return text.replace(QUOTED_STRING, " ");
}

export function tokenizeSpecWords(text: string): string[] {
  return (text.match(WORD_TOKEN) ?? []).map((token) => token.toLowerCase());
}

export function isNumericSpecToken(token: string): boolean {
  return /\p{N}/u.test(token);
}

export function containsTokenRun(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0) return true;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    if (needle.every((token, offset) => haystack[start + offset] === token)) return true;
  }
  return false;
}

export function numberWordToDigits(token: string): string | undefined {
  return DIGITS_BY_NUMBER_WORD[token];
}

function hexEscapeForPattern(character: string): string {
  return `\\x${character.charCodeAt(0).toString(16).padStart(2, "0")}`;
}

export function buildWholeWordPattern(literal: string): RegExp {
  const escaped = literal
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}\p{N}\u0080-\u{10FFFF}]/gu, hexEscapeForPattern))
    .join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}
