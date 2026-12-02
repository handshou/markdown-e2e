import { CLAUDE_CLI_PROVIDER_NAME, createClaudeCliLlmProvider } from "./claude-cli-llm-provider.ts";
import type { LlmProvider } from "./llm-provider-interface.ts";

export const KNOWN_LLM_PROVIDER_NAMES = [CLAUDE_CLI_PROVIDER_NAME] as const;

export class UnknownLlmProviderError extends Error {
  constructor(providerName: string) {
    super(
      `Unknown LLM provider: ${providerName}. Available: ${KNOWN_LLM_PROVIDER_NAMES.join(", ")}`,
    );
    this.name = "UnknownLlmProviderError";
  }
}

export function createLlmProviderByName(
  providerName: string,
  options: { model?: string; environment: Readonly<Record<string, string | undefined>> },
): LlmProvider {
  if (providerName === CLAUDE_CLI_PROVIDER_NAME) return createClaudeCliLlmProvider(options);
  throw new UnknownLlmProviderError(providerName);
}
