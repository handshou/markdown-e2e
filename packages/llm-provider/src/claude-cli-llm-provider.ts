import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import {
  LlmCallTimedOutError,
  LlmOutputInvalidError,
  type LlmProvider,
  LlmProviderUnavailableError,
  type StructuredOutputRequest,
} from "./llm-provider-interface.ts";

export const CLAUDE_CLI_PROVIDER_NAME = "claude-cli";

export type ClaudeCliProviderOptions = {
  model?: string;
  executable?: string;
  environment: Readonly<Record<string, string | undefined>>;
};

export function buildClaudeCliArguments(
  request: Pick<StructuredOutputRequest, "systemPrompt" | "jsonSchema">,
  model: string | undefined,
): string[] {
  return [
    "--print",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(request.jsonSchema),
    "--system-prompt",
    request.systemPrompt,
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    ...(model ? ["--model", model] : []),
    "--tools",
    "",
  ];
}

type ClaudeCliProcessResult = { stdout: string; stderr: string; exitCode: number | null };

function runClaudeCli(
  executable: string,
  cliArguments: string[],
  prompt: string,
  timeoutMs: number,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<ClaudeCliProcessResult | "timed-out"> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, cliArguments, {
      cwd: tmpdir(),
      env: environment as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve(timedOut ? "timed-out" : { stdout, stderr, exitCode });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(prompt);
  });
}

type ClaudeCliResultEnvelope = {
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  total_cost_usd?: number;
  duration_ms?: number;
  modelUsage?: Record<string, unknown>;
};

export function createClaudeCliLlmProvider(options: ClaudeCliProviderOptions): LlmProvider {
  const executable = options.executable ?? "claude";
  return {
    providerName: CLAUDE_CLI_PROVIDER_NAME,
    async requestStructuredOutput(request) {
      const startedAt = Date.now();
      let processResult: ClaudeCliProcessResult | "timed-out";
      try {
        processResult = await runClaudeCli(
          executable,
          buildClaudeCliArguments(request, options.model),
          request.prompt,
          request.timeoutMs,
          options.environment,
        );
      } catch (error) {
        throw new LlmProviderUnavailableError(
          CLAUDE_CLI_PROVIDER_NAME,
          `could not start \`${executable}\` (${(error as Error).message})`,
        );
      }
      if (processResult === "timed-out") {
        throw new LlmCallTimedOutError(CLAUDE_CLI_PROVIDER_NAME, request.timeoutMs);
      }

      let envelope: ClaudeCliResultEnvelope;
      try {
        envelope = JSON.parse(processResult.stdout) as ClaudeCliResultEnvelope;
      } catch {
        throw new LlmProviderUnavailableError(
          CLAUDE_CLI_PROVIDER_NAME,
          `\`${executable}\` exited with code ${processResult.exitCode} and no JSON result: ${(processResult.stderr || processResult.stdout).trim().slice(0, 300)}`,
        );
      }
      if (envelope.is_error || processResult.exitCode !== 0) {
        throw new LlmProviderUnavailableError(
          CLAUDE_CLI_PROVIDER_NAME,
          `\`${executable}\` reported an error: ${String(envelope.result ?? processResult.stderr).slice(0, 300)}`,
        );
      }
      if (envelope.structured_output === undefined || envelope.structured_output === null) {
        throw new LlmOutputInvalidError(
          CLAUDE_CLI_PROVIDER_NAME,
          "the reply had no structured output",
        );
      }
      return {
        output: envelope.structured_output,
        durationMs: Date.now() - startedAt,
        costUsd: envelope.total_cost_usd,
        model: Object.keys(envelope.modelUsage ?? {}).join("+") || undefined,
      };
    },
  };
}
