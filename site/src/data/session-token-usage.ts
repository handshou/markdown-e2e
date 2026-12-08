import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "astro/zod";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";

const SESSION_TOKEN_USAGE_FILE = "token-usage.json";
const TOKENS_PER_MILLION = 1_000_000;
const TOKENS_PER_THOUSAND = 1000;

const sessionRunTokenUsageSchema = z.object({
  run: z.string(),
  totalTokens: z.number().int().nonnegative(),
});

export type SessionRunTokenUsage = z.infer<typeof sessionRunTokenUsageSchema>;

export function readSessionRunTokenUsage(sessionId: string): SessionRunTokenUsage[] {
  const tokenUsageFile = join(
    FLOW_SITE_CONTENT_DIRECTORY,
    "sessions",
    sessionId,
    SESSION_TOKEN_USAGE_FILE,
  );
  if (!existsSync(tokenUsageFile)) return [];
  return z
    .array(sessionRunTokenUsageSchema)
    .parse(JSON.parse(readFileSync(tokenUsageFile, "utf8")));
}

export function formatTokenCount(tokens: number): string {
  if (tokens >= TOKENS_PER_MILLION) return `${(tokens / TOKENS_PER_MILLION).toFixed(1)}M`;
  if (tokens >= TOKENS_PER_THOUSAND) return `${Math.round(tokens / TOKENS_PER_THOUSAND)}k`;
  return String(tokens);
}

export function formatSessionTokenUsage(runTokenUsage: SessionRunTokenUsage[]): string {
  const sessionTotalTokens = runTokenUsage.reduce((sum, run) => sum + run.totalTokens, 0);
  const sessionTotal = `${formatTokenCount(sessionTotalTokens)} tokens`;
  if (runTokenUsage.length < 2) return sessionTotal;
  const eachRun = runTokenUsage.map((run) => `${run.run} ${formatTokenCount(run.totalTokens)}`);
  return `${sessionTotal} (${eachRun.join(", ")})`;
}
