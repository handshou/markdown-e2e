import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createPlaywrightSnapshotFinder } from "@markdown-e2e/element-finder";
import { createScriptedFakeLlmProvider, meterLlmProviderCalls } from "@markdown-e2e/llm-provider";
import { parseMarkdownSpec } from "@markdown-e2e/spec-format";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  readFixtureShopSwitch,
  writeFixtureShopSwitch,
} from "../../../fixture-app/fixture-shop-switch.ts";
import {
  type RunningFixtureApp,
  startFixtureAppServerWithOwnSwitches,
} from "../../../fixture-app/serve-fixture-app.ts";
import { createLlmStepInterpreter } from "./llm-step-interpreter.ts";
import { type MarkdownE2eRunOptions, runMarkdownE2e } from "./markdown-e2e-run.ts";
import { runPrerequisiteCommand } from "./prerequisite-check.ts";
import { loadProjectConfig, UsageOrConfigError } from "./project-config.ts";
import { formatRunReportForPeople, type PrerequisiteReport, type RunReport } from "./run-report.ts";
import {
  createRunnerTestProject,
  HAND_WRITTEN_EXAMPLE_SCRIPTS,
  type HandWrittenStepEntry,
  type RunnerTestProject,
} from "./runner-test-project.ts";
import { createStepInterpreterForRun } from "./step-interpreter-for-run.ts";

const cliPath = join(dirname(fileURLToPath(import.meta.url)), "markdown-e2e-cli.ts");
const runCli = promisify(execFile);
const GIFT_WRAP_SPEC = "gift-wrap-the-basket";
const GIFT_WRAP_SENTENCE = "Gift wrap is switched on for the shop.";

let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  fixtureApp = await startFixtureAppServerWithOwnSwitches();
});

beforeEach(async () => {
  await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", false);
});

afterAll(async () => {
  await fixtureApp.stop();
});

async function giftWrapProject(): Promise<RunnerTestProject> {
  const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 2000 });
  for (const [specName, entries] of Object.entries(HAND_WRITTEN_EXAMPLE_SCRIPTS)) {
    await project.writeHandWrittenScript(specName, entries);
  }
  return project;
}

async function rewriteProjectConfig(
  project: RunnerTestProject,
  change: (config: Record<string, unknown>) => void,
): Promise<void> {
  const configPath = join(project.projectDirectory, "markdown-e2e.config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  change(config);
  await writeFile(configPath, JSON.stringify(config, null, 2));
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
      shellEnvironment: process.env,
      ...overrides,
    },
    createStepInterpreterForRun,
  );
  return report;
}

function readPrerequisite(report: RunReport): PrerequisiteReport | undefined {
  return report.specs[0]?.prerequisites[0];
}

describe("prerequisites in the project config", () => {
  it("reads check and fix commands and gives the time limit a default", async () => {
    const project = await giftWrapProject();
    const { config } = await loadProjectConfig(project.projectDirectory);
    expect(Object.keys(config.prerequisites)).toEqual(["gift-wrap-switched-on"]);
    expect(config.prerequisites["gift-wrap-switched-on"]?.fix).toMatch(/gift-wrap/);
    expect(config.prerequisiteCommandTimeoutMs).toBe(60_000);
  });

  it("defaults to no prerequisites", async () => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      delete config.prerequisites;
    });
    expect((await loadProjectConfig(project.projectDirectory)).config.prerequisites).toEqual({});
  });

  it.each([
    ["a prerequisite with no check", { "seeded-order": { fix: "true" } }],
    ["an empty check", { "seeded-order": { check: " " } }],
    ["an unknown field", { "seeded-order": { check: "true", repair: "true" } }],
    ["an id a spec could not name", { "seeded order": { check: "true" } }],
  ])("rejects %s", async (_case, prerequisites) => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      config.prerequisites = prerequisites;
    });
    await expect(loadProjectConfig(project.projectDirectory)).rejects.toThrow(UsageOrConfigError);
  });
});

describe("running a prerequisite command", () => {
  const options = { workingDirectory: process.cwd(), timeoutMs: 5000, environment: process.env };

  it("succeeds on exit 0 and fails on any other exit, keeping the end of the output", async () => {
    expect(await runPrerequisiteCommand("echo fine", options)).toEqual({
      succeeded: true,
      outcome: "exited 0",
      outputTail: "fine",
    });
    expect(await runPrerequisiteCommand("echo nope >&2; exit 7", options)).toEqual({
      succeeded: false,
      outcome: "exited 7",
      outputTail: "nope",
    });
  });

  it("runs in the directory it is given", async () => {
    const project = await giftWrapProject();
    const result = await runPrerequisiteCommand("test -f markdown-e2e.config.json", {
      ...options,
      workingDirectory: project.projectDirectory,
    });
    expect(result.succeeded).toBe(true);
  });

  it("stops a command that outlives the time limit, with what it started", async () => {
    const startedAt = Date.now();
    const result = await runPrerequisiteCommand("sleep 30 & sleep 30", {
      ...options,
      timeoutMs: 300,
    });
    expect(result).toMatchObject({ succeeded: false, outcome: "did not finish within 300 ms" });
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });
});

describe("prerequisites during a run", () => {
  it("stops before the step that needs an unmet prerequisite, as an environment error", async () => {
    const project = await giftWrapProject();
    const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)]);
    expect(report.exitCode).toBe(3);
    expect(report.summary).toMatchObject({ specsFailed: 0, specsWithEnvironmentError: 1 });
    expect(report.summary.stepsByStatus.failed).toBe(0);
    const spec = report.specs[0];
    expect(spec?.status).toBe("environment-error");
    expect(spec?.steps.map((step) => step.status)).toEqual(["passed", "passed", "not-run"]);
    expect(spec?.environmentError).toBe(
      `Prerequisite not met before step 3: "${GIFT_WRAP_SENTENCE}" (\`gift-wrap-switched-on\`). A fix command is configured; run again with --fix-prerequisites to use it.`,
    );
    expect(readPrerequisite(report)).toMatchObject({
      id: "gift-wrap-switched-on",
      sentence: GIFT_WRAP_SENTENCE,
      neededFromStep: 3,
      status: "not-met",
      fixAvailable: true,
      detail: "check command exited 1: Fixture shop switch gift-wrap is off",
    });
    expect(await readFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap")).toBe(false);
  });

  it("runs the fix under --fix-prerequisites, checks again and carries on", async () => {
    const project = await giftWrapProject();
    const scriptBefore = await project.readScriptText(GIFT_WRAP_SPEC);
    const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)], {
      fixPrerequisites: true,
      strict: true,
    });
    expect(report.exitCode).toBe(0);
    expect(report.options.fixPrerequisites).toBe(true);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "passed",
      "passed",
    ]);
    expect(readPrerequisite(report)).toMatchObject({ status: "fixed", fixAvailable: true });
    expect(readPrerequisite(report)?.detail).toBeUndefined();
    expect(await project.readScriptText(GIFT_WRAP_SPEC)).toBe(scriptBefore);
  });

  it("reports a prerequisite that already holds as met and does not run the fix", async () => {
    const project = await giftWrapProject();
    await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", true);
    await rewriteProjectConfig(project, (config) => {
      const prerequisites = config.prerequisites as Record<string, { fix: string }>;
      (prerequisites["gift-wrap-switched-on"] as { fix: string }).fix = "touch fix-was-run";
    });
    const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)], {
      fixPrerequisites: true,
    });
    expect(report.exitCode).toBe(0);
    expect(readPrerequisite(report)?.status).toBe("met");
    await expect(readFile(join(project.projectDirectory, "fix-was-run"))).rejects.toThrow(/ENOENT/);
  });

  it("says so when the fix was run and the check still fails", async () => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      const prerequisites = config.prerequisites as Record<string, { fix: string }>;
      (prerequisites["gift-wrap-switched-on"] as { fix: string }).fix =
        "echo cannot reach it; exit 4";
    });
    const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)], {
      fixPrerequisites: true,
    });
    expect(report.exitCode).toBe(3);
    expect(report.specs[0]?.environmentError).toMatch(
      /Its fix command was run and the check still fails\.$/,
    );
    expect(readPrerequisite(report)).toMatchObject({
      status: "not-met",
      detail:
        "check command exited 1: Fixture shop switch gift-wrap is off; fix command exited 4: cannot reach it; after the fix, check command exited 1: Fixture shop switch gift-wrap is off",
    });
  });

  it("says when no fix exists, with or without --fix-prerequisites", async () => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      const prerequisites = config.prerequisites as Record<string, { fix?: string }>;
      delete prerequisites["gift-wrap-switched-on"]?.fix;
    });
    for (const fixPrerequisites of [false, true]) {
      const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)], {
        fixPrerequisites,
      });
      expect(report.exitCode).toBe(3);
      expect(report.specs[0]?.environmentError).toMatch(/No fix command is configured for it\.$/);
      expect(readPrerequisite(report)).toMatchObject({ status: "not-met", fixAvailable: false });
    }
  });

  it("treats a check that runs out of time as not met", async () => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      config.prerequisites = { "gift-wrap-switched-on": { check: "sleep 30" } };
      config.prerequisiteCommandTimeoutMs = 300;
    });
    const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)]);
    expect(report.exitCode).toBe(3);
    expect(readPrerequisite(report)?.detail).toBe("check command did not finish within 300 ms");
  });

  it("checks a prerequisite with no step named before step 1, and runs commands in the project directory", async () => {
    const project = await giftWrapProject();
    const spec = await readFile(project.specPath(GIFT_WRAP_SPEC), "utf8");
    await project.writeSpec(GIFT_WRAP_SPEC, spec.replace(" (needed from step 3)", ""));
    await rewriteProjectConfig(project, (config) => {
      config.prerequisites = {
        "gift-wrap-switched-on": {
          check:
            'test -f seeded && test "$MARKDOWN_E2E_APP $MARKDOWN_E2E_ENVIRONMENT" = "shop local"',
          fix: 'echo "$MARKDOWN_E2E_BASE_URL" > seeded',
        },
      };
    });
    const unmet = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)]);
    expect(unmet.specs[0]?.steps.map((step) => step.status)).toEqual([
      "not-run",
      "not-run",
      "not-run",
    ]);
    expect(unmet.specs[0]?.environmentError).toMatch(/^Prerequisite not met before step 1: /);
    const fixed = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)], {
      fixPrerequisites: true,
    });
    expect(readPrerequisite(fixed)).toMatchObject({ status: "fixed", neededFromStep: 1 });
    expect((await readFile(join(project.projectDirectory, "seeded"), "utf8")).trim()).toBe(
      fixtureApp.baseUrl,
    );
  });

  it("reports a prerequisite as not checked when an earlier step failed first", async () => {
    const project = await giftWrapProject();
    const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS[GIFT_WRAP_SPEC] as HandWrittenStepEntry[];
    await project.writeHandWrittenScript(
      GIFT_WRAP_SPEC,
      entries.with(1, {
        ...(entries[1] as HandWrittenStepEntry),
        actions: [{ kind: "click", locator: { role: "button", name: "Add to trolley" } }],
      }),
    );
    const report = await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.status).toBe("failed");
    expect(readPrerequisite(report)).toMatchObject({ status: "not-checked", durationMs: 0 });
  });

  it("still runs the next spec after one stops on a prerequisite", async () => {
    const project = await giftWrapProject();
    const report = await replayWithoutLlm([
      project.specPath(GIFT_WRAP_SPEC),
      project.specPath("sign-in"),
    ]);
    expect(report.exitCode).toBe(3);
    expect(report.specs.map((spec) => spec.status)).toEqual(["environment-error", "passed"]);
    expect(report.specs[1]?.prerequisites).toEqual([]);
  });

  it("refuses a spec whose prerequisite id has no config entry, before anything runs", async () => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      config.prerequisites = {};
    });
    await expect(replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)])).rejects.toThrow(
      UsageOrConfigError,
    );
    await expect(replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)])).rejects.toThrow(
      /does not define: `gift-wrap-switched-on` \(line 9\)/,
    );
  });

  it("keeps prerequisites out of the LLM prompt and out of the step hashes", async () => {
    const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 2000 });
    await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", true);
    const withPrerequisites = await readFile(project.specPath(GIFT_WRAP_SPEC), "utf8");
    const withoutPrerequisites = withPrerequisites.replace(/## Prerequisites\n\n- .*\n\n/, "");
    expect(withoutPrerequisites).not.toContain("gift-wrap-switched-on");
    expect(parseMarkdownSpec(withPrerequisites).steps.map((step) => step.stepHash)).toEqual(
      parseMarkdownSpec(withoutPrerequisites).steps.map((step) => step.stepHash),
    );

    const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS[GIFT_WRAP_SPEC] as HandWrittenStepEntry[];
    const stepTexts = parseMarkdownSpec(withPrerequisites).steps.map((step) => step.text);
    const fake = createScriptedFakeLlmProvider((request) => {
      const entry = entries[stepTexts.findIndex((text) => request.prompt.includes(text))];
      return { actions: entry?.actions, needsAnotherLook: false, checks: entry?.checks };
    });
    const llmProvider = meterLlmProviderCalls(fake);
    const { report } = await runMarkdownE2e(
      {
        specArguments: [project.specPath(GIFT_WRAP_SPEC)],
        noLlm: false,
        headed: false,
        strict: false,
        shellEnvironment: process.env,
      },
      () => ({
        stepInterpreter: createLlmStepInterpreter({
          elementFinder: createPlaywrightSnapshotFinder({ llmProvider, llmCallTimeoutMs: 1000 }),
        }),
        llmUsage: llmProvider,
      }),
    );
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "discovered",
      "discovered",
      "discovered",
    ]);
    expect(fake.receivedRequests).toHaveLength(3);
    for (const request of fake.receivedRequests) {
      const sent = JSON.stringify(request);
      expect(sent).not.toContain("gift-wrap-switched-on");
      expect(sent).not.toContain(GIFT_WRAP_SENTENCE);
      expect(sent).not.toMatch(/prerequisite/i);
    }
    expect(await project.readScriptText(GIFT_WRAP_SPEC)).not.toMatch(/prerequisite/i);
  });
});

describe("prerequisites in the report and on the command line", () => {
  it("lists each prerequisite with its status in the report for people", async () => {
    const project = await giftWrapProject();
    const unmet = formatRunReportForPeople(
      await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)]),
    );
    expect(unmet).toContain(
      `    NOT MET     ${GIFT_WRAP_SENTENCE} \`gift-wrap-switched-on\` (needed from step 3)`,
    );
    expect(unmet).toContain("ENVIRONMENT ERROR: Prerequisite not met before step 3");
    const fixed = formatRunReportForPeople(
      await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)], { fixPrerequisites: true }),
    );
    expect(fixed).toContain(`    fixed       ${GIFT_WRAP_SENTENCE}`);
    const met = formatRunReportForPeople(
      await replayWithoutLlm([project.specPath(GIFT_WRAP_SPEC)]),
    );
    expect(met).toContain(`    met         ${GIFT_WRAP_SENTENCE}`);
    const none = formatRunReportForPeople(await replayWithoutLlm([project.specPath("sign-in")]));
    expect(none).not.toMatch(/Prerequisites/);
  });

  it("exits 3 when a prerequisite is not met, and 0 with --fix-prerequisites", async () => {
    const project = await giftWrapProject();
    const commandLine = [cliPath, "run", project.specPath(GIFT_WRAP_SPEC), "--no-llm", "--json"];
    const unmet = await runCli(process.execPath, commandLine).catch(
      (error: { code: number; stdout: string }) => error,
    );
    expect((unmet as { code: number }).code).toBe(3);
    expect(JSON.parse(unmet.stdout).specs[0].prerequisites[0]).toMatchObject({
      id: "gift-wrap-switched-on",
      status: "not-met",
      fixAvailable: true,
    });
    const fixed = await runCli(process.execPath, [...commandLine, "--fix-prerequisites"]);
    expect(JSON.parse(fixed.stdout).specs[0].prerequisites[0].status).toBe("fixed");
  });

  it("exits 2 when a spec names a prerequisite the config does not define", async () => {
    const project = await giftWrapProject();
    await rewriteProjectConfig(project, (config) => {
      config.prerequisites = {};
    });
    const failure = await runCli(process.execPath, [
      cliPath,
      "run",
      project.specPath(GIFT_WRAP_SPEC),
      "--no-llm",
    ]).catch((error: { code: number; stderr: string }) => error);
    expect((failure as { code: number }).code).toBe(2);
    expect((failure as { stderr: string }).stderr).toMatch(
      /Spec names a prerequisite the project config does not define: `gift-wrap-switched-on`/,
    );
  });
});
