import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type RunningFixtureApp,
  startFixtureAppServerWithOwnSwitches,
} from "../../../fixture-app/serve-fixture-app.ts";
import { writeFixtureShopSwitch } from "../../../fixture-app/fixture-shop-switch.ts";
import { type MarkdownE2eRunOptions, runMarkdownE2e } from "./markdown-e2e-run.ts";
import type { RunReport } from "./run-report.ts";
import {
  createRunnerTestProject,
  HAND_WRITTEN_EXAMPLE_SCRIPTS,
  type HandWrittenStepEntry,
  type RunnerTestProject,
} from "./runner-test-project.ts";
import { createStepInterpreterForRun } from "./step-interpreter-for-run.ts";

const cliPath = join(dirname(fileURLToPath(import.meta.url)), "markdown-e2e-cli.ts");
const runCli = promisify(execFile);

let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  fixtureApp = await startFixtureAppServerWithOwnSwitches();
});

afterAll(async () => {
  await fixtureApp.stop();
});

async function projectWithHandWrittenScripts(
  elementTimeoutMs?: number,
): Promise<RunnerTestProject> {
  const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs });
  for (const [specName, entries] of Object.entries(HAND_WRITTEN_EXAMPLE_SCRIPTS)) {
    await project.writeHandWrittenScript(specName, entries);
  }
  return project;
}

async function replayWithoutLlm(
  specArguments: string[],
  overrides: Partial<MarkdownE2eRunOptions> = {},
): Promise<RunReport> {
  const { report } = await runMarkdownE2e(
    {
      specArguments,
      noLlm: true,
      headed: false,
      strict: false,
      shellEnvironment: {},
      ...overrides,
    },
    createStepInterpreterForRun,
  );
  return report;
}

function withEntryReplaced(
  specName: string,
  stepIndex: number,
  replacement: Partial<HandWrittenStepEntry>,
): HandWrittenStepEntry[] {
  const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS[specName] as HandWrittenStepEntry[];
  return entries.with(stepIndex, {
    ...(entries[stepIndex] as HandWrittenStepEntry),
    ...replacement,
  });
}

describe("replaying saved scripts with no LLM", () => {
  it("passes every example spec, including rows that load late, and saves a JSON report", async () => {
    const project = await projectWithHandWrittenScripts();
    await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", true);
    const scriptBefore = await project.readScriptText("cancel-an-order");
    const { report, reportPath } = await runMarkdownE2e(
      {
        specArguments: [join(project.projectDirectory, "specs")],
        noLlm: true,
        headed: false,
        strict: true,
        shellEnvironment: {},
      },
      createStepInterpreterForRun,
    );
    expect(report.exitCode).toBe(0);
    expect(report.summary).toMatchObject({ specs: 5, specsPassed: 5, llmCalls: 0 });
    expect(report.summary.stepsByStatus.passed).toBe(14);
    expect(JSON.parse(await readFile(reportPath, "utf8"))).toEqual(report);
    expect(await project.readScriptText("cancel-an-order")).toBe(scriptBefore);
  });

  it("fails a step whose saved element is gone, and does not run the steps after it", async () => {
    const project = await projectWithHandWrittenScripts(1500);
    await project.writeHandWrittenScript(
      "add-to-basket",
      withEntryReplaced("add-to-basket", 1, {
        actions: [{ kind: "click", locator: { role: "button", name: "Add to trolley" } }],
      }),
    );
    const scriptBefore = await project.readScriptText("add-to-basket");
    const report = await replayWithoutLlm([project.specPath("add-to-basket")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "failed",
      "not-run",
    ]);
    expect(report.specs[0]?.steps[1]?.failure).toMatchObject({
      kind: "saved-element-missing",
      pageCondition: "settled",
    });
    expect(await project.readScriptText("add-to-basket")).toBe(scriptBefore);
  });

  it("fails a check that does not hold, as a failed test and not an environment error", async () => {
    const project = await projectWithHandWrittenScripts(1500);
    await project.writeSpec(
      "add-to-basket",
      (await readFile(project.specPath("add-to-basket"), "utf8")).replace(
        'a row that contains "Blue mug" and "£8.00"',
        'a row that contains "Blue mug" and "£9.00"',
      ),
    );
    await project.writeHandWrittenScript(
      "add-to-basket",
      withEntryReplaced("add-to-basket", 2, {
        checks: [
          {
            kind: "visible",
            expectation: 1,
            locator: { role: "row", containing: ["Blue mug", "£9.00"] },
          },
        ],
      }),
    );
    const report = await replayWithoutLlm([project.specPath("add-to-basket")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.status).toBe("failed");
    expect(report.specs[0]?.steps[2]?.failure).toMatchObject({
      kind: "expectation-not-met",
      pageCondition: "settled",
    });
  });

  it("says when a failed check ran out of time on a page that was still loading", async () => {
    const project = await projectWithHandWrittenScripts(300);
    const report = await replayWithoutLlm([project.specPath("cancel-an-order")]);
    expect(report.specs[0]?.steps[1]?.failure).toMatchObject({
      kind: "expectation-not-met",
      pageCondition: "still-changing",
    });
    expect(report.specs[0]?.steps[1]?.failure?.message).toMatch(/may be a slow page/);
  });

  it("refuses a saved check that no longer says what the expectation says", async () => {
    const project = await projectWithHandWrittenScripts();
    await project.writeHandWrittenScript(
      "sign-in",
      withEntryReplaced("sign-in", 1, {
        checks: [
          {
            kind: "visible",
            expectation: 1,
            locator: { role: "heading", name: "Welcome back, Bob" },
          },
          { kind: "visible", expectation: 2, locator: { role: "button", name: "Sign out" } },
        ],
      }),
    );
    const report = await replayWithoutLlm([project.specPath("sign-in")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure?.kind).toBe("saved-check-does-not-match-expectation");
  });

  it("fails a step that has no saved entry", async () => {
    const project = await projectWithHandWrittenScripts();
    await project.writeSpec(
      "sign-in",
      (await readFile(project.specPath("sign-in"), "utf8")).replace(
        "Go to the sign in page.",
        "Open the sign in page.",
      ),
    );
    const report = await replayWithoutLlm([project.specPath("sign-in")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[0]?.failure?.kind).toBe("no-saved-entry");
  });

  it("reports an app that does not answer as an environment error, exit 3", async () => {
    const stopped = await startFixtureAppServerWithOwnSwitches();
    await stopped.stop();
    const project = await createRunnerTestProject(stopped);
    await project.writeHandWrittenScript("sign-in", HAND_WRITTEN_EXAMPLE_SCRIPTS["sign-in"] ?? []);
    const report = await replayWithoutLlm([project.specPath("sign-in")]);
    expect(report.exitCode).toBe(3);
    expect(report.specs[0]?.status).toBe("environment-error");
    expect(report.specs[0]?.steps.every((step) => step.status === "not-run")).toBe(true);
    expect(report.summary.stepsByStatus.failed).toBe(0);
  });
});

describe("markdown-e2e command line", () => {
  it("prints the report, saves it and exits 0 on a passing replay", async () => {
    const project = await projectWithHandWrittenScripts();
    const reportPath = join(project.projectDirectory, "report.json");
    const { stdout } = await runCli(process.execPath, [
      cliPath,
      "run",
      project.specPath("sign-in"),
      "--no-llm",
      "--report",
      reportPath,
    ]);
    expect(stdout).toMatch(/Specs: 1 passed, 0 failed/);
    expect(stdout).toMatch(/0 LLM calls/);
    expect(JSON.parse(await readFile(reportPath, "utf8")).exitCode).toBe(0);
  });

  it("exits 1 on a failed step and prints the JSON report with --json", async () => {
    const project = await projectWithHandWrittenScripts(1000);
    await project.writeHandWrittenScript(
      "sign-in",
      withEntryReplaced("sign-in", 0, {
        actions: [{ kind: "click", locator: { role: "link", name: "Log in" } }],
      }),
    );
    const failure = await runCli(process.execPath, [
      cliPath,
      "run",
      project.specPath("sign-in"),
      "--no-llm",
      "--json",
    ]).catch((error: { code: number; stdout: string }) => error);
    expect((failure as { code: number }).code).toBe(1);
    expect(JSON.parse(failure.stdout).specs[0].steps[0].failure.kind).toBe("saved-element-missing");
  });

  it("exits 2 on a usage error and on a spec that does not parse", async () => {
    const usage = await runCli(process.execPath, [cliPath, "run"]).catch((error) => error);
    expect(usage.code).toBe(2);
    const project = await projectWithHandWrittenScripts();
    await project.writeSpec("sign-in", "# No frontmatter\n1. Step\n");
    const badSpec = await runCli(process.execPath, [
      cliPath,
      "run",
      project.specPath("sign-in"),
      "--no-llm",
    ]).catch((error) => error);
    expect(badSpec.code).toBe(2);
    expect(badSpec.stderr).toMatch(/Spec format error at line 1/);
  });
});
