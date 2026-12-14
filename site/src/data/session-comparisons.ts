import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "astro/zod";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";

const label = z.string().trim().min(1);
const source = z.url({ protocol: /^https?$/ }).optional();
const comparisonRows = z
  .array(
    z.object({
      line: label,
      input: z.string(),
      expected: z.string(),
      produced: z.string(),
      source,
      note: label.optional(),
    }),
  )
  .min(1);
const sessionComparisons = z.array(
  z.object({
    title: label,
    evidence: label,
    source,
    rows: comparisonRows,
  }),
);

function readComparisonFile(path: string) {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

export function readSessionComparisons(sessionId: string, read = readComparisonFile) {
  const input = read(join(FLOW_SITE_CONTENT_DIRECTORY, "sessions", sessionId, "comparisons.json"));
  if (input === undefined) return [];
  return sessionComparisons
    .parse(JSON.parse(input))
    .map((item) => {
      const rows = item.rows
        .map((row) => ({ ...row, differs: row.expected !== row.produced }))
        .toSorted((a, b) => Number(b.differs) - Number(a.differs));
      return { ...item, rows, differences: rows.filter((row) => row.differs).length };
    })
    .toSorted((a, b) => Number(b.differences > 0) - Number(a.differences > 0));
}

export type SessionComparison = ReturnType<typeof readSessionComparisons>[number];
