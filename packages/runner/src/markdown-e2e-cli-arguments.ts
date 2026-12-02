import { parseArgs } from "node:util";
import { UsageOrConfigError } from "./project-config.ts";

export const MARKDOWN_E2E_USAGE = `Usage: markdown-e2e run <spec file or directory>... [options]

Options:
  --no-llm            Replay the saved script only; any gap fails
  --headed            Show the browser, slowed down
  --strict            Exit 1 when a step was discovered or passed with changes
  --fix-prerequisites Run a prerequisite's fix command when its check fails
  --env <name>        Environment from the project config (default: its defaultEnvironment)
  --provider <name>   LLM provider (default: from the project config)
  --finder <name>     Element finder (default: from the project config)
  --model <name>      Model for the LLM provider (default: the provider's own default)
  --report <path>     Where to save the JSON report (default: .runs/ in the project directory)
  --json              Print the JSON report instead of the report for people
  --help              Show this help

Exit codes: 0 all steps passed, 1 a step failed, 2 usage or configuration error, 3 environment error`;

export type MarkdownE2eCliArguments =
  | { command: "help" }
  | {
      command: "run";
      specArguments: string[];
      noLlm: boolean;
      headed: boolean;
      strict: boolean;
      fixPrerequisites: boolean;
      json: boolean;
      environment?: string;
      provider?: string;
      finder?: string;
      model?: string;
      reportPath?: string;
    };

export function parseMarkdownE2eCliArguments(argv: readonly string[]): MarkdownE2eCliArguments {
  let parsed: ReturnType<typeof parseCliTokens>;
  try {
    parsed = parseCliTokens(argv);
  } catch (error) {
    throw new UsageOrConfigError(`Command line not understood: ${(error as Error).message}`);
  }
  const { values, positionals } = parsed;
  if (values.help) return { command: "help" };
  const [command, ...specArguments] = positionals;
  if (command !== "run") {
    throw new UsageOrConfigError(
      command ? `Unknown command: ${command}. The only command is \`run\`.` : "No command given.",
    );
  }
  if (specArguments.length === 0) {
    throw new UsageOrConfigError("No spec given: name a spec file or a directory of specs to run.");
  }
  if (values.record) {
    throw new UsageOrConfigError("--record is not built yet.");
  }
  return {
    command: "run",
    specArguments,
    noLlm: values["no-llm"] ?? false,
    headed: values.headed ?? false,
    strict: values.strict ?? false,
    fixPrerequisites: values["fix-prerequisites"] ?? false,
    json: values.json ?? false,
    environment: values.env,
    provider: values.provider,
    finder: values.finder,
    model: values.model,
    reportPath: values.report,
  };
}

function parseCliTokens(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      "no-llm": { type: "boolean" },
      headed: { type: "boolean" },
      strict: { type: "boolean" },
      "fix-prerequisites": { type: "boolean" },
      json: { type: "boolean" },
      record: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      env: { type: "string" },
      provider: { type: "string" },
      finder: { type: "string" },
      model: { type: "string" },
      report: { type: "string" },
    },
  });
}
