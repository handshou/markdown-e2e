export type StructuredOutputRequest = {
  systemPrompt: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  timeoutMs: number;
};

export type StructuredOutputResponse = {
  output: unknown;
  durationMs: number;
  costUsd?: number;
  model?: string;
};

export type LlmProvider = {
  providerName: string;
  requestStructuredOutput: (request: StructuredOutputRequest) => Promise<StructuredOutputResponse>;
};

export class LlmProviderUnavailableError extends Error {
  constructor(providerName: string, detail: string) {
    super(`LLM provider ${providerName} is unavailable: ${detail}`);
    this.name = "LlmProviderUnavailableError";
  }
}

export class LlmCallTimedOutError extends Error {
  constructor(providerName: string, timeoutMs: number) {
    super(`LLM call to ${providerName} timed out after ${timeoutMs} ms`);
    this.name = "LlmCallTimedOutError";
  }
}

export class LlmOutputInvalidError extends Error {
  constructor(providerName: string, detail: string) {
    super(`LLM output from ${providerName} was not usable: ${detail}`);
    this.name = "LlmOutputInvalidError";
  }
}

export type LlmCallRecord = { durationMs: number; costUsd: number; model: string | undefined };

export type MeteredLlmProvider = LlmProvider & {
  readCallCount: () => number;
  readCostUsd: () => number;
  readCallRecords: () => readonly LlmCallRecord[];
  readModelNames: () => string[];
};

export function meterLlmProviderCalls(provider: LlmProvider): MeteredLlmProvider {
  const records: LlmCallRecord[] = [];
  let callCount = 0;
  return {
    providerName: provider.providerName,
    async requestStructuredOutput(request) {
      callCount += 1;
      const startedAt = Date.now();
      try {
        const response = await provider.requestStructuredOutput(request);
        records.push({
          durationMs: response.durationMs,
          costUsd: response.costUsd ?? 0,
          model: response.model,
        });
        return response;
      } catch (error) {
        records.push({ durationMs: Date.now() - startedAt, costUsd: 0, model: undefined });
        throw error;
      }
    },
    readCallCount: () => callCount,
    readCostUsd: () => records.reduce((sum, record) => sum + record.costUsd, 0),
    readCallRecords: () => records,
    readModelNames: () => [
      ...new Set(records.flatMap((record) => (record.model ? [record.model] : []))),
    ],
  };
}
