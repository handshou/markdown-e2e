import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import type { ProjectSecrets } from "@markdown-e2e/credentials";
import {
  type ParsedSpec,
  parseMarkdownSpec,
  type ScriptFile,
  type SpecStep,
  scriptPathForSpecPath,
  serializeScriptFile,
} from "@markdown-e2e/spec-format";
import type { Browser } from "playwright";
import { trackInFlightRequests } from "./page-condition.ts";
import {
  assertPrerequisitesAreConfigured,
  describeUnmetPrerequisites,
  ensurePrerequisite,
  type PrerequisiteRunSettings,
} from "./prerequisite-check.ts";
import type { AppUnderTest } from "./project-config.ts";
import { EnvironmentError } from "./run-errors.ts";
import type { PrerequisiteReport, SpecReport, StepReport } from "./run-report.ts";
import { replaySavedStep } from "./saved-step-replay.ts";
import {
  readScriptFileIfPresent,
  replaceSavedStepEntry,
  writeScriptFile,
} from "./script-file-store.ts";
import type { StepInterpreter, StepRunContext } from "./step-interpreter.ts";

export type LlmUsageMeter = {
  readCallCount: () => number;
  readCostUsd: () => number;
  readModelNames: () => string[];
};

export type SpecRunInput = {
  specPath: string;
  projectDirectory: string;
  browser: Browser;
  resolveApp: (appName: string) => AppUnderTest;
  loadSecrets: (app: AppUnderTest) => Promise<ProjectSecrets>;
  stepInterpreter: StepInterpreter | undefined;
  llmUsage: LlmUsageMeter;
  prerequisites: PrerequisiteRunSettings;
  onStepFinished?: (step: StepReport) => void;
  onPrerequisiteChecked?: (prerequisite: PrerequisiteReport) => void;
};

async function assertAppAnswers(app: AppUnderTest): Promise<void> {
  try {
    await fetch(app.baseUrl, {
      signal: AbortSignal.timeout(app.elementTimeoutMs),
      redirect: "manual",
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code ?? (error as Error).message;
    throw new EnvironmentError(
      `App ${app.appName} did not answer at ${app.baseUrl} (${cause}). The runner does not start the app.`,
    );
  }
}

async function runOneStep(
  context: StepRunContext,
  step: SpecStep,
  script: { current: ScriptFile; changed: boolean },
  spec: ParsedSpec,
  stepInterpreter: StepInterpreter | undefined,
): Promise<Pick<StepReport, "status" | "failure" | "changes" | "notes">> {
  const savedEntry = script.current.steps.find((entry) => entry.stepHash === step.stepHash);
  if (savedEntry) {
    const replayed = await replaySavedStep(context, step, savedEntry, stepInterpreter);
    if (replayed.status === "passed-with-changes") {
      script.current = replaceSavedStepEntry(script.current, spec, replayed.entry);
      script.changed = true;
      return { status: replayed.status, changes: replayed.changes };
    }
    return replayed.status === "failed"
      ? { status: "failed", failure: replayed.failure }
      : { status: "passed" };
  }
  if (!stepInterpreter) {
    return {
      status: "failed",
      failure: {
        kind: "no-saved-entry",
        message:
          "The script file has no entry for this step as it is now worded, and this run does not use the LLM.",
      },
    };
  }
  const discovered = await stepInterpreter.discoverStep(context, step);
  if (!discovered.discovered) return { status: "failed", failure: discovered.failure };
  script.current = replaceSavedStepEntry(script.current, spec, discovered.entry);
  script.changed = true;
  return {
    status: "discovered",
    ...(discovered.notes.length > 0 ? { notes: discovered.notes } : {}),
  };
}

export async function runSpecFile(input: SpecRunInput): Promise<SpecReport> {
  const startedAt = Date.now();
  const callsAtStart = input.llmUsage.readCallCount();
  const costAtStart = input.llmUsage.readCostUsd();
  const spec = parseMarkdownSpec(await readFile(input.specPath, "utf8"));
  const app = input.resolveApp(spec.app);
  assertPrerequisitesAreConfigured(spec, input.specPath, input.prerequisites.commandsById);
  const scriptPath = scriptPathForSpecPath(input.specPath);
  const scriptOnDisk = await readScriptFileIfPresent(scriptPath);
  const script = { current: scriptOnDisk, changed: false };
  const steps: StepReport[] = [];
  const checkedPrerequisites = new Map<string, PrerequisiteReport>();
  let environmentError: string | undefined;
  let scriptFileWritten = false;

  const reportBase = {
    specPath: relative(input.projectDirectory, input.specPath),
    title: spec.title,
    app: spec.app,
  };

  let serializedOnDisk = scriptOnDisk.steps.length > 0 ? serializeScriptFile(scriptOnDisk) : "";
  const persistScriptIfChanged = async () => {
    if (!script.changed) return;
    script.changed = false;
    const serialized = serializeScriptFile(script.current);
    if (serialized === serializedOnDisk) return;
    await writeScriptFile(scriptPath, script.current);
    serializedOnDisk = serialized;
    scriptFileWritten = true;
  };

  try {
    await assertAppAnswers(app);
    const secrets = await input.loadSecrets(app);
    const browserContext = await input.browser.newContext({ baseURL: app.baseUrl });
    try {
      const page = await browserContext.newPage();
      trackInFlightRequests(page);
      const context: StepRunContext = {
        page,
        projectDirectory: input.projectDirectory,
        baseUrl: app.baseUrl,
        elementTimeoutMs: app.elementTimeoutMs,
        secrets,
        secretDescriptions: app.secretDescriptions,
      };
      await page.goto(app.baseUrl, { timeout: app.elementTimeoutMs });

      for (const step of spec.steps) {
        const neededNow = spec.prerequisites.filter(
          (prerequisite) => prerequisite.neededFromStep === step.number,
        );
        for (const prerequisite of neededNow) {
          const prerequisiteReport = await ensurePrerequisite(prerequisite, {
            ...input.prerequisites,
            projectDirectory: input.projectDirectory,
            app,
            redactSecretValues: secrets.redactSecretValues,
          });
          checkedPrerequisites.set(prerequisite.id, prerequisiteReport);
          input.onPrerequisiteChecked?.(prerequisiteReport);
        }
        const unmet = neededNow.flatMap((prerequisite) => {
          const checked = checkedPrerequisites.get(prerequisite.id);
          return checked?.status === "not-met" ? [checked] : [];
        });
        if (unmet.length > 0) {
          throw new EnvironmentError(
            describeUnmetPrerequisites(unmet, step.number, input.prerequisites.runFixCommands),
          );
        }
        const stepStartedAt = Date.now();
        const callsBefore = input.llmUsage.readCallCount();
        const outcome = await runOneStep(context, step, script, spec, input.stepInterpreter);
        await persistScriptIfChanged();
        const stepReport: StepReport = {
          number: step.number,
          text: step.text,
          stepHash: step.stepHash,
          durationMs: Date.now() - stepStartedAt,
          llmCalls: input.llmUsage.readCallCount() - callsBefore,
          ...outcome,
        };
        steps.push(stepReport);
        input.onStepFinished?.(stepReport);
        if (stepReport.status === "failed") break;
      }
    } finally {
      await browserContext.close();
    }
  } catch (error) {
    if (
      !(error instanceof EnvironmentError) &&
      (error as Error).name !== "LlmProviderUnavailableError"
    ) {
      throw error;
    }
    environmentError = (error as Error).message;
  }

  for (const step of spec.steps.slice(steps.length)) {
    steps.push({
      number: step.number,
      text: step.text,
      stepHash: step.stepHash,
      status: "not-run",
      durationMs: 0,
      llmCalls: 0,
    });
  }

  return {
    ...reportBase,
    status: environmentError
      ? "environment-error"
      : steps.some((step) => step.status === "failed")
        ? "failed"
        : "passed",
    durationMs: Date.now() - startedAt,
    llmCalls: input.llmUsage.readCallCount() - callsAtStart,
    llmCostUsd: input.llmUsage.readCostUsd() - costAtStart,
    scriptFileWritten,
    ...(environmentError ? { environmentError } : {}),
    prerequisites: spec.prerequisites.map(
      (prerequisite): PrerequisiteReport =>
        checkedPrerequisites.get(prerequisite.id) ?? {
          id: prerequisite.id,
          sentence: prerequisite.sentence,
          neededFromStep: prerequisite.neededFromStep,
          status: "not-checked",
          fixAvailable: input.prerequisites.commandsById[prerequisite.id]?.fix !== undefined,
          durationMs: 0,
        },
    ),
    steps,
  };
}
