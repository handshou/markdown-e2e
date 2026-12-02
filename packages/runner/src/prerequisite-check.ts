import { spawn } from "node:child_process";
import { relative } from "node:path";
import type { ParsedSpec, SpecPrerequisite } from "@markdown-e2e/spec-format";
import {
  type AppUnderTest,
  type PrerequisiteCommands,
  PROJECT_CONFIG_FILE_NAME,
  UsageOrConfigError,
} from "./project-config.ts";
import type { PrerequisiteReport } from "./run-report.ts";

export const PREREQUISITE_COMMAND_OUTPUT_TAIL_LENGTH = 400;
const PREREQUISITE_COMMAND_OUTPUT_DRAIN_MS = 100;

export type PrerequisiteRunSettings = {
  commandsById: Readonly<Record<string, PrerequisiteCommands>>;
  commandTimeoutMs: number;
  runFixCommands: boolean;
  environmentName: string;
  shellEnvironment: Readonly<Record<string, string | undefined>>;
};

export type PrerequisiteCheckContext = PrerequisiteRunSettings & {
  projectDirectory: string;
  app: AppUnderTest;
  redactSecretValues: (text: string) => string;
};

export type PrerequisiteCommandResult = {
  succeeded: boolean;
  outcome: string;
  outputTail: string;
};

export function assertPrerequisitesAreConfigured(
  spec: ParsedSpec,
  specPath: string,
  commandsById: Readonly<Record<string, PrerequisiteCommands>>,
): void {
  const missing = spec.prerequisites.filter((prerequisite) => !commandsById[prerequisite.id]);
  if (missing.length === 0) return;
  const named = missing
    .map((prerequisite) => `\`${prerequisite.id}\` (line ${prerequisite.sourceLine})`)
    .join(", ");
  throw new UsageOrConfigError(
    `Spec names a prerequisite the project config does not define: ${named} in ${relative(process.cwd(), specPath)}. Add it under \`prerequisites\` in ${PROJECT_CONFIG_FILE_NAME} with a \`check\` command.`,
  );
}

function killCommandProcessGroup(processId: number | undefined): void {
  if (processId === undefined) return;
  try {
    process.kill(-processId, "SIGKILL");
  } catch {
    try {
      process.kill(processId, "SIGKILL");
    } catch {
      return;
    }
  }
}

export function runPrerequisiteCommand(
  command: string,
  options: {
    workingDirectory: string;
    timeoutMs: number;
    environment: Readonly<Record<string, string | undefined>>;
  },
): Promise<PrerequisiteCommandResult> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      shell: true,
      cwd: options.workingDirectory,
      env: options.environment,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let timedOut = false;
    const collectOutput = (chunk: Buffer) => {
      output = `${output}${chunk.toString("utf8")}`.slice(
        -4 * PREREQUISITE_COMMAND_OUTPUT_TAIL_LENGTH,
      );
    };
    child.stdout.on("data", collectOutput);
    child.stderr.on("data", collectOutput);
    const timer = setTimeout(() => {
      timedOut = true;
      killCommandProcessGroup(child.pid);
    }, options.timeoutMs);
    let settled = false;
    const finish = (succeeded: boolean, outcome: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({
        succeeded,
        outcome,
        outputTail: output.trim().slice(-PREREQUISITE_COMMAND_OUTPUT_TAIL_LENGTH),
      });
    };
    child.once("error", (error) => finish(false, `could not be started (${error.message})`));
    child.once("exit", (exitCode, signal) => {
      const finishWithExit = () => {
        if (timedOut) finish(false, `did not finish within ${options.timeoutMs} ms`);
        else if (exitCode === 0) finish(true, "exited 0");
        else finish(false, exitCode === null ? `was ended by ${signal}` : `exited ${exitCode}`);
      };
      child.once("close", finishWithExit);
      setTimeout(finishWithExit, PREREQUISITE_COMMAND_OUTPUT_DRAIN_MS);
    });
  });
}

function describeCommandResult(commandKind: "check" | "fix", result: PrerequisiteCommandResult) {
  const output = result.outputTail ? `: ${result.outputTail.replace(/\s+/g, " ")}` : "";
  return `${commandKind} command ${result.outcome}${output}`;
}

export async function ensurePrerequisite(
  prerequisite: SpecPrerequisite,
  context: PrerequisiteCheckContext,
): Promise<PrerequisiteReport> {
  const startedAt = Date.now();
  const commands = context.commandsById[prerequisite.id];
  if (!commands) {
    throw new UsageOrConfigError(
      `Spec names a prerequisite the project config does not define: \`${prerequisite.id}\``,
    );
  }
  const commandOptions = {
    workingDirectory: context.projectDirectory,
    timeoutMs: context.commandTimeoutMs,
    environment: {
      ...context.shellEnvironment,
      MARKDOWN_E2E_ENVIRONMENT: context.environmentName,
      MARKDOWN_E2E_APP: context.app.appName,
      MARKDOWN_E2E_BASE_URL: context.app.baseUrl,
    },
  };
  const report = (status: PrerequisiteReport["status"], details: string[]): PrerequisiteReport => ({
    id: prerequisite.id,
    sentence: prerequisite.sentence,
    neededFromStep: prerequisite.neededFromStep,
    status,
    fixAvailable: commands.fix !== undefined,
    durationMs: Date.now() - startedAt,
    ...(details.length > 0 ? { detail: context.redactSecretValues(details.join("; ")) } : {}),
  });

  const firstCheck = await runPrerequisiteCommand(commands.check, commandOptions);
  if (firstCheck.succeeded) return report("met", []);
  const details = [describeCommandResult("check", firstCheck)];
  if (!context.runFixCommands || commands.fix === undefined) return report("not-met", details);

  const fix = await runPrerequisiteCommand(commands.fix, commandOptions);
  details.push(describeCommandResult("fix", fix));
  const secondCheck = await runPrerequisiteCommand(commands.check, commandOptions);
  if (secondCheck.succeeded) return report("fixed", []);
  details.push(`after the fix, ${describeCommandResult("check", secondCheck)}`);
  return report("not-met", details);
}

function describeFixForUnmetPrerequisite(
  prerequisite: PrerequisiteReport,
  fixCommandsWereRun: boolean,
): string {
  if (!prerequisite.fixAvailable) return "No fix command is configured for it.";
  return fixCommandsWereRun
    ? "Its fix command was run and the check still fails."
    : "A fix command is configured; run again with --fix-prerequisites to use it.";
}

export function describeUnmetPrerequisites(
  unmet: readonly PrerequisiteReport[],
  stepNumber: number,
  fixCommandsWereRun: boolean,
): string {
  return unmet
    .map(
      (prerequisite) =>
        `Prerequisite not met before step ${stepNumber}: "${prerequisite.sentence}" (\`${prerequisite.id}\`). ${describeFixForUnmetPrerequisite(prerequisite, fixCommandsWereRun)}`,
    )
    .join(" ");
}
