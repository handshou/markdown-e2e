import { createHash } from "node:crypto";

export type StepHash = string & { readonly __brand: "StepHash" };

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function computeStepHash(stepText: string, expectations: readonly string[]): StepHash {
  const canonical = JSON.stringify({
    text: collapseWhitespace(stepText),
    expectations: expectations.map(collapseWhitespace),
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16) as StepHash;
}
