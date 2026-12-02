import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { PREREQUISITE_ID_PATTERN } from "@markdown-e2e/spec-format";
import { z } from "zod";

export const PROJECT_CONFIG_FILE_NAME = "markdown-e2e.config.json";
export const DEFAULT_ELEMENT_TIMEOUT_MS = 15_000;
export const DEFAULT_LLM_CALL_TIMEOUT_MS = 180_000;
export const DEFAULT_HEADED_SLOW_MO_MS = 400;
export const DEFAULT_PREREQUISITE_COMMAND_TIMEOUT_MS = 60_000;

const appConfigSchema = z.strictObject({
  environments: z.record(z.string(), z.strictObject({ baseUrl: z.url() })),
  elementTimeoutMs: z.number().int().positive().default(DEFAULT_ELEMENT_TIMEOUT_MS),
  secrets: z.record(z.string().regex(/^[A-Z][A-Z0-9_]*$/), z.string()).default({}),
});

const prerequisiteCommandsSchema = z.strictObject({
  check: z.string().trim().min(1),
  fix: z.string().trim().min(1).optional(),
});

const projectConfigSchema = z.strictObject({
  defaultEnvironment: z.string().default("local"),
  apps: z.record(z.string(), appConfigSchema),
  llm: z
    .strictObject({
      provider: z.string().default("claude-cli"),
      model: z.string().optional(),
      callTimeoutMs: z.number().int().positive().default(DEFAULT_LLM_CALL_TIMEOUT_MS),
    })
    .prefault({}),
  finder: z.string().default("playwright-snapshot"),
  headedSlowMoMs: z.number().int().min(0).default(DEFAULT_HEADED_SLOW_MO_MS),
  prerequisites: z
    .record(z.string().regex(PREREQUISITE_ID_PATTERN), prerequisiteCommandsSchema)
    .default({}),
  prerequisiteCommandTimeoutMs: z
    .number()
    .int()
    .positive()
    .default(DEFAULT_PREREQUISITE_COMMAND_TIMEOUT_MS),
});

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type AppConfig = z.infer<typeof appConfigSchema>;
export type PrerequisiteCommands = z.infer<typeof prerequisiteCommandsSchema>;

export class UsageOrConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageOrConfigError";
  }
}

export type LoadedProject = { projectDirectory: string; config: ProjectConfig };

async function findProjectDirectory(startDirectory: string): Promise<string | undefined> {
  let directory = resolve(startDirectory);
  for (;;) {
    try {
      await readFile(join(directory, PROJECT_CONFIG_FILE_NAME));
      return directory;
    } catch {
      const parent = dirname(directory);
      if (parent === directory) return undefined;
      directory = parent;
    }
  }
}

export async function loadProjectConfig(startDirectory: string): Promise<LoadedProject> {
  const projectDirectory = await findProjectDirectory(startDirectory);
  if (!projectDirectory) {
    throw new UsageOrConfigError(
      `Project config not found: no ${PROJECT_CONFIG_FILE_NAME} in ${resolve(startDirectory)} or any directory above it`,
    );
  }
  const configPath = join(projectDirectory, PROJECT_CONFIG_FILE_NAME);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    throw new UsageOrConfigError(
      `Project config is not valid JSON: ${configPath}: ${(error as Error).message}`,
    );
  }
  const parsed = projectConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UsageOrConfigError(
      `Project config is not valid: ${configPath}: ${z.prettifyError(parsed.error)}`,
    );
  }
  return { projectDirectory, config: parsed.data };
}

export type AppUnderTest = {
  appName: string;
  baseUrl: string;
  elementTimeoutMs: number;
  secretDescriptions: Readonly<Record<string, string>>;
};

export function resolveAppUnderTest(
  config: ProjectConfig,
  appName: string,
  environmentName: string,
): AppUnderTest {
  const app = config.apps[appName];
  if (!app) {
    throw new UsageOrConfigError(
      `Spec names an app the project config does not define: ${appName} (defined: ${Object.keys(config.apps).join(", ")})`,
    );
  }
  const environment = app.environments[environmentName];
  if (!environment) {
    throw new UsageOrConfigError(
      `App ${appName} has no environment named ${environmentName} (defined: ${Object.keys(app.environments).join(", ")})`,
    );
  }
  return {
    appName,
    baseUrl: environment.baseUrl,
    elementTimeoutMs: app.elementTimeoutMs,
    secretDescriptions: app.secrets,
  };
}
