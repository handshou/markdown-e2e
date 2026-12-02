import { createElementFinderByName } from "@markdown-e2e/element-finder";
import { createLlmProviderByName, meterLlmProviderCalls } from "@markdown-e2e/llm-provider";
import { createLlmStepInterpreter } from "./llm-step-interpreter.ts";
import type { StepInterpreterFactory } from "./markdown-e2e-run.ts";
import { UsageOrConfigError } from "./project-config.ts";

export const createStepInterpreterForRun: StepInterpreterFactory = (project, options) => {
  if (options.noLlm) {
    return {
      stepInterpreter: undefined,
      llmUsage: { readCallCount: () => 0, readCostUsd: () => 0, readModelNames: () => [] },
    };
  }
  const { config } = project;
  const secretNames = new Set(
    Object.values(config.apps).flatMap((app) => Object.keys(app.secrets)),
  );
  const environmentWithoutSecrets = Object.fromEntries(
    Object.entries(options.shellEnvironment).filter(([name]) => !secretNames.has(name)),
  );
  try {
    const llmProvider = meterLlmProviderCalls(
      createLlmProviderByName(options.provider ?? config.llm.provider, {
        model: options.model ?? config.llm.model,
        environment: environmentWithoutSecrets,
      }),
    );
    const elementFinder = createElementFinderByName(options.finder ?? config.finder, {
      llmProvider,
      llmCallTimeoutMs: config.llm.callTimeoutMs,
    });
    return {
      stepInterpreter: createLlmStepInterpreter({ elementFinder }),
      llmUsage: llmProvider,
    };
  } catch (error) {
    const name = (error as Error).name;
    if (name === "UnknownLlmProviderError" || name === "UnknownElementFinderError") {
      throw new UsageOrConfigError((error as Error).message);
    }
    throw error;
  }
};
