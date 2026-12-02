import type { StepInterpreterFactory } from "./markdown-e2e-run.ts";

export const createStepInterpreterForRun: StepInterpreterFactory = () => ({
  stepInterpreter: undefined,
  llmUsage: { readCallCount: () => 0, readCostUsd: () => 0 },
});
