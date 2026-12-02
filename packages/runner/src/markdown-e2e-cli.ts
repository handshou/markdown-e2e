#!/usr/bin/env node
import { relative } from "node:path";
import { ScriptFileInvalidError, SpecFormatError } from "@markdown-e2e/spec-format";
import { MARKDOWN_E2E_USAGE, parseMarkdownE2eCliArguments } from "./markdown-e2e-cli-arguments.ts";
import { runMarkdownE2e } from "./markdown-e2e-run.ts";
import { UsageOrConfigError } from "./project-config.ts";
import { EnvironmentError } from "./run-errors.ts";
import {
  EXIT_CODE_ALL_PASSED,
  EXIT_CODE_ENVIRONMENT,
  EXIT_CODE_USAGE_OR_CONFIG,
  formatRunReportForPeople,
} from "./run-report.ts";
import { createStepInterpreterForRun } from "./step-interpreter-for-run.ts";

async function runCommandLine(argv: readonly string[]): Promise<number> {
  const cliArguments = parseMarkdownE2eCliArguments(argv);
  if (cliArguments.command === "help") {
    console.log(MARKDOWN_E2E_USAGE);
    return EXIT_CODE_ALL_PASSED;
  }
  const { json, command: _command, ...runOptions } = cliArguments;
  const { report, reportPath } = await runMarkdownE2e(
    {
      ...runOptions,
      shellEnvironment: process.env,
      onStepFinished: (specPath, step) => {
        if (!json) {
          console.error(
            `${relative(process.cwd(), specPath)}  step ${step.number}: ${step.status}`,
          );
        }
      },
      onPrerequisiteChecked: (specPath, prerequisite) => {
        if (!json) {
          console.error(
            `${relative(process.cwd(), specPath)}  prerequisite ${prerequisite.id}: ${prerequisite.status}`,
          );
        }
      },
    },
    createStepInterpreterForRun,
  );
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(formatRunReportForPeople(report));
    console.log(`Report saved: ${relative(process.cwd(), reportPath)}`);
  }
  return report.exitCode;
}

try {
  process.exitCode = await runCommandLine(process.argv.slice(2));
} catch (error) {
  if (
    error instanceof UsageOrConfigError ||
    error instanceof SpecFormatError ||
    error instanceof ScriptFileInvalidError ||
    (error as Error).name === "SecretValueMissingError"
  ) {
    console.error((error as Error).message);
    if (error instanceof UsageOrConfigError) console.error(`\n${MARKDOWN_E2E_USAGE}`);
    process.exitCode = EXIT_CODE_USAGE_OR_CONFIG;
  } else if (error instanceof EnvironmentError) {
    console.error(`Environment error: ${error.message}`);
    process.exitCode = EXIT_CODE_ENVIRONMENT;
  } else {
    throw error;
  }
}
