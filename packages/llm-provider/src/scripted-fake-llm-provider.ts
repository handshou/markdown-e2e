import type { LlmProvider, StructuredOutputRequest } from "./llm-provider-interface.ts";

export type ScriptedLlmReply = (request: StructuredOutputRequest) => unknown;

export type ScriptedFakeLlmProvider = LlmProvider & {
  receivedRequests: StructuredOutputRequest[];
};

export function createScriptedFakeLlmProvider(reply: ScriptedLlmReply): ScriptedFakeLlmProvider {
  const receivedRequests: StructuredOutputRequest[] = [];
  return {
    providerName: "scripted-fake",
    receivedRequests,
    async requestStructuredOutput(request) {
      receivedRequests.push(request);
      const output = reply(request);
      if (output instanceof Error) throw output;
      return { output, durationMs: 0, costUsd: 0, model: "scripted-fake" };
    },
  };
}
