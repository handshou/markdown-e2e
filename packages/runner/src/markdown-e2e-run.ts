import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { loadProjectSecrets, type ProjectSecrets } from "@markdown-e2e/credentials";
import { type Browser, chromium } from "playwright";
import {
  type AppUnderTest,
  type LoadedProject,
  loadProjectConfig,
  resolveAppUnderTest,
} from "./project-config.ts";
import { EnvironmentError } from "./run-errors.ts";
import {
  buildRunReport,
  type PrerequisiteReport,
  type RunReport,
  type SpecReport,
  type StepReport,
} from "./run-report.ts";
import { collectSpecFilePaths } from "./spec-file-collection.ts";
import { type LlmUsageMeter, runSpecFile } from "./spec-run.ts";
import type { StepInterpreter } from "./step-interpreter.ts";

export type MarkdownE2eRunOptions = {
  specArguments: string[];
  environment?: string;
  noLlm: boolean;
  headed: boolean;
  strict: boolean;
  fixPrerequisites?: boolean;
  provider?: string;
  finder?: string;
  model?: string;
  reportPath?: string;
  shellEnvironment: Readonly<Record<string, string | undefined>>;
  onStepFinished?: (specPath: string, step: StepReport) => void;
  onPrerequisiteChecked?: (specPath: string, prerequisite: PrerequisiteReport) => void;
};

export type StepInterpreterSetup = {
  stepInterpreter: StepInterpreter | undefined;
  llmUsage: LlmUsageMeter;
};

export type StepInterpreterFactory = (
  project: LoadedProject,
  options: MarkdownE2eRunOptions,
) => StepInterpreterSetup;

export const RUN_REPORTS_DIRECTORY_NAME = ".runs";

async function launchChromium(headed: boolean, slowMoMs: number): Promise<Browser> {
  try {
    return await chromium.launch({ headless: !headed, slowMo: headed ? slowMoMs : 0 });
  } catch (error) {
    throw new EnvironmentError(
      `Browser could not be started: ${(error as Error).message.split("\n")[0]}. Run \`pnpm exec playwright install chromium\` if the browser build is missing.`,
    );
  }
}

export async function runMarkdownE2e(
  options: MarkdownE2eRunOptions,
  createStepInterpreter: StepInterpreterFactory,
): Promise<{ report: RunReport; reportPath: string }> {
  const startedAt = new Date();
  const specPaths = await collectSpecFilePaths(options.specArguments);
  const project = await loadProjectConfig(dirname(specPaths[0] as string));
  const { config, projectDirectory } = project;
  const environment = options.environment ?? config.defaultEnvironment;
  const { stepInterpreter, llmUsage } = createStepInterpreter(project, options);

  const secretsByApp = new Map<string, Promise<ProjectSecrets>>();
  const loadSecrets = (app: AppUnderTest) => {
    const cached =
      secretsByApp.get(app.appName) ??
      loadProjectSecrets({
        projectDirectory,
        secretNames: Object.keys(app.secretDescriptions),
        shellEnvironment: options.shellEnvironment,
      });
    secretsByApp.set(app.appName, cached);
    return cached;
  };

  const specs: SpecReport[] = [];
  const browser = await launchChromium(options.headed, config.headedSlowMoMs);
  try {
    for (const specPath of specPaths) {
      specs.push(
        await runSpecFile({
          specPath,
          projectDirectory,
          browser,
          resolveApp: (appName) => resolveAppUnderTest(config, appName, environment),
          loadSecrets,
          stepInterpreter,
          llmUsage,
          prerequisites: {
            commandsById: config.prerequisites,
            commandTimeoutMs: config.prerequisiteCommandTimeoutMs,
            runFixCommands: options.fixPrerequisites ?? false,
            environmentName: environment,
            shellEnvironment: options.shellEnvironment,
          },
          onStepFinished: (step) => options.onStepFinished?.(specPath, step),
          onPrerequisiteChecked: (prerequisite) =>
            options.onPrerequisiteChecked?.(specPath, prerequisite),
        }),
      );
    }
  } finally {
    await browser.close();
  }

  const report = buildRunReport({
    startedAt,
    durationMs: Date.now() - startedAt.getTime(),
    options: {
      environment,
      noLlm: options.noLlm,
      headed: options.headed,
      strict: options.strict,
      fixPrerequisites: options.fixPrerequisites ?? false,
      provider: options.provider ?? config.llm.provider,
      finder: options.finder ?? config.finder,
      model: options.model ?? config.llm.model ?? null,
    },
    llmModels: llmUsage.readModelNames(),
    specs,
  });
  const reportPath =
    options.reportPath ??
    join(
      projectDirectory,
      RUN_REPORTS_DIRECTORY_NAME,
      `${startedAt.toISOString().replace(/[:.]/g, "-")}-report.json`,
    );
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return { report, reportPath };
}
