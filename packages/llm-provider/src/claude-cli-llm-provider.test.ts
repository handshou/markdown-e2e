import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildClaudeCliArguments, createClaudeCliLlmProvider } from "./claude-cli-llm-provider.ts";
import {
  LlmCallTimedOutError,
  LlmOutputInvalidError,
  LlmProviderUnavailableError,
} from "./llm-provider-interface.ts";

const request = {
  systemPrompt: "system",
  prompt: "the prompt",
  jsonSchema: { type: "object" },
  timeoutMs: 5000,
};

async function fakeClaudeExecutable(shellBody: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "markdown-e2e-fake-claude-"));
  const executable = join(directory, "claude");
  await writeFile(executable, `#!/bin/sh\n${shellBody}\n`);
  await chmod(executable, 0o755);
  return executable;
}

function providerFor(executable: string) {
  return createClaudeCliLlmProvider({ executable, environment: { PATH: process.env.PATH } });
}

describe("claude-cli provider", () => {
  it("disables every tool and passes no model unless one is configured", () => {
    const cliArguments = buildClaudeCliArguments(request, undefined);
    expect(cliArguments.slice(-2)).toEqual(["--tools", ""]);
    expect(cliArguments).toContain("--strict-mcp-config");
    expect(cliArguments).not.toContain("--model");
    expect(buildClaudeCliArguments(request, "some-model")).toContain("some-model");
  });

  it("sends the prompt on stdin and returns the structured output with its cost", async () => {
    const executable = await fakeClaudeExecutable(
      `prompt=$(cat)\nprintf '{"is_error":false,"structured_output":{"echo":"%s"},"total_cost_usd":0.25,"modelUsage":{"model-x":{}}}' "$prompt"`,
    );
    const response = await providerFor(executable).requestStructuredOutput(request);
    expect(response.output).toEqual({ echo: "the prompt" });
    expect(response.costUsd).toBe(0.25);
    expect(response.model).toBe("model-x");
  });

  it("treats a missing executable and a reported error as the provider being unavailable", async () => {
    await expect(
      providerFor("/nonexistent/claude").requestStructuredOutput(request),
    ).rejects.toThrow(LlmProviderUnavailableError);
    const notLoggedIn = await fakeClaudeExecutable(
      `cat >/dev/null\nprintf '{"is_error":true,"result":"Please run /login"}'\nexit 1`,
    );
    await expect(providerFor(notLoggedIn).requestStructuredOutput(request)).rejects.toThrow(
      /Please run \/login/,
    );
  });

  it("treats a reply with no structured output as invalid output, not as unavailable", async () => {
    const executable = await fakeClaudeExecutable(
      `cat >/dev/null\nprintf '{"is_error":false,"result":"hello"}'`,
    );
    await expect(providerFor(executable).requestStructuredOutput(request)).rejects.toThrow(
      LlmOutputInvalidError,
    );
  });

  it("stops a call that runs past its time limit", async () => {
    const executable = await fakeClaudeExecutable("exec sleep 30");
    await expect(
      providerFor(executable).requestStructuredOutput({ ...request, timeoutMs: 200 }),
    ).rejects.toThrow(LlmCallTimedOutError);
  });
});
