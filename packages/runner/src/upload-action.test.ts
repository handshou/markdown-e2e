import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPlaywrightSnapshotFinder } from "@markdown-e2e/element-finder";
import {
  createScriptedFakeLlmProvider,
  meterLlmProviderCalls,
  type ScriptedLlmReply,
  type StructuredOutputRequest,
} from "@markdown-e2e/llm-provider";
import { ScriptFileInvalidError } from "@markdown-e2e/spec-format";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtureShopSwitch } from "../../../fixture-app/fixture-shop-switch.ts";
import {
  type RunningFixtureApp,
  startFixtureAppServerWithOwnSwitches,
} from "../../../fixture-app/serve-fixture-app.ts";
import { createLlmStepInterpreter } from "./llm-step-interpreter.ts";
import { runMarkdownE2e } from "./markdown-e2e-run.ts";
import type { RunReport } from "./run-report.ts";
import {
  createRunnerTestProject,
  HAND_WRITTEN_EXAMPLE_SCRIPTS,
  type HandWrittenStepEntry,
  type RunnerTestProject,
} from "./runner-test-project.ts";
import { createStepInterpreterForRun } from "./step-interpreter-for-run.ts";

const committedExampleSpecsDirectory = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../examples/specs/shop",
);
const IMPORT_ORDERS_ENTRIES = HAND_WRITTEN_EXAMPLE_SCRIPTS[
  "import-orders"
] as HandWrittenStepEntry[];
const ORDERS_FILE_BUTTON = { role: "button", name: "Orders file" };

let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  fixtureApp = await startFixtureAppServerWithOwnSwitches();
});

afterAll(async () => {
  await fixtureApp.stop();
});

async function importOrdersProject(
  entries: HandWrittenStepEntry[] = IMPORT_ORDERS_ENTRIES,
): Promise<RunnerTestProject> {
  const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 2000 });
  await project.writeHandWrittenScript("import-orders", entries);
  return project;
}

function withOrdersUploadOf(file: string): HandWrittenStepEntry[] {
  return IMPORT_ORDERS_ENTRIES.with(1, {
    ...(IMPORT_ORDERS_ENTRIES[1] as HandWrittenStepEntry),
    actions: [{ kind: "upload", locator: ORDERS_FILE_BUTTON, file }],
  });
}

async function replayWithoutLlm(specArguments: string[], strict = false): Promise<RunReport> {
  const { report } = await runMarkdownE2e(
    { specArguments, noLlm: true, headed: false, strict, shellEnvironment: {} },
    createStepInterpreterForRun,
  );
  return report;
}

async function discoverWithFakeLlm(
  project: RunnerTestProject,
  reply: ScriptedLlmReply,
): Promise<{ report: RunReport; requests: StructuredOutputRequest[] }> {
  const fake = createScriptedFakeLlmProvider(reply);
  const llmProvider = meterLlmProviderCalls(fake);
  const { report } = await runMarkdownE2e(
    {
      specArguments: [project.specPath("import-orders")],
      noLlm: false,
      headed: false,
      strict: false,
      shellEnvironment: {},
    },
    () => ({
      stepInterpreter: createLlmStepInterpreter({
        elementFinder: createPlaywrightSnapshotFinder({ llmProvider, llmCallTimeoutMs: 1000 }),
      }),
      llmUsage: llmProvider,
    }),
  );
  return { report, requests: fake.receivedRequests };
}

function replyWithEntries(entries: HandWrittenStepEntry[]): ScriptedLlmReply {
  return (request) => {
    const stepNumber = ["Open the import page", "orders.csv", "returns.csv"].findIndex((marker) =>
      (/^STEP\n {2}(.*)$/m.exec(request.prompt)?.[1] ?? "").includes(marker),
    );
    const entry = entries[stepNumber] as HandWrittenStepEntry;
    return { actions: entry.actions, needsAnotherLook: false, checks: entry.checks };
  };
}

describe("replaying a saved upload with no LLM", () => {
  it("uploads through a file input and through a drop area that opens the file chooser", async () => {
    const project = await importOrdersProject();
    const report = await replayWithoutLlm([project.specPath("import-orders")], true);
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "passed",
      "passed",
    ]);
  });

  it("uploads the file's own contents, so a different file fails the expectation", async () => {
    const project = await importOrdersProject();
    await writeFile(
      join(project.projectDirectory, "upload-files/orders.csv"),
      "order,item\n2001,Blue mug\n",
    );
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure?.kind).toBe("expectation-not-met");
  });

  it("refuses a saved file that the step's own text does not name, before acting", async () => {
    const project = await importOrdersProject(withOrdersUploadOf("upload-files/returns.csv"));
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "failed",
      "not-run",
    ]);
    expect(report.specs[0]?.steps[1]?.failure).toMatchObject({
      kind: "saved-upload-file-not-named-by-step",
      message: expect.stringContaining("upload-files/returns.csv"),
    });
  });

  it("reports a missing file as an environment error that names the path, exit 3", async () => {
    const project = await importOrdersProject();
    await rm(join(project.projectDirectory, "upload-files/orders.csv"));
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.exitCode).toBe(3);
    expect(report.specs[0]?.status).toBe("environment-error");
    expect(report.specs[0]?.environmentError).toMatch(
      /Upload file not found: upload-files\/orders\.csv/,
    );
    expect(report.summary.stepsByStatus.failed).toBe(0);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "not-run",
      "not-run",
    ]);
  });

  it("reports a directory in place of the file as an environment error", async () => {
    const project = await importOrdersProject();
    await project.writeSpec(
      "import-orders",
      (await readFile(project.specPath("import-orders"), "utf8")).replace(
        '"upload-files/orders.csv"',
        '"upload-files"',
      ),
    );
    await project.writeHandWrittenScript("import-orders", withOrdersUploadOf("upload-files"));
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.exitCode).toBe(3);
    expect(report.specs[0]?.environmentError).toMatch(/is not a file/);
  });

  it("does not upload a link that leads outside the project directory", async () => {
    const project = await importOrdersProject();
    const outsideDirectory = await mkdtemp(join(tmpdir(), "markdown-e2e-outside-"));
    await writeFile(join(outsideDirectory, "private.csv"), "order\n1\n2\n3\n");
    const linkPath = join(project.projectDirectory, "upload-files/orders.csv");
    await rm(linkPath);
    await symlink(join(outsideDirectory, "private.csv"), linkPath);
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure).toMatchObject({
      kind: "action-failed",
      message: expect.stringContaining("outside the project directory"),
    });
  });

  it("uploads a link that stays inside the project directory", async () => {
    const project = await importOrdersProject();
    const linkPath = join(project.projectDirectory, "upload-files/orders.csv");
    await writeFile(
      join(project.projectDirectory, "real-orders.csv"),
      await readFile(linkPath, "utf8"),
    );
    await rm(linkPath);
    await symlink(join(project.projectDirectory, "real-orders.csv"), linkPath);
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.specs[0]?.steps[1]?.status).toBe("passed");
  });

  it.each(["../outside.csv", "/etc/hosts"])(
    "refuses a script file whose upload path is %s",
    async (file) => {
      const project = await importOrdersProject();
      const script = JSON.parse(await project.readScriptText("import-orders"));
      script.steps[1].actions[0].file = file;
      await writeFile(project.scriptPath("import-orders"), JSON.stringify(script));
      await expect(replayWithoutLlm([project.specPath("import-orders")])).rejects.toThrow(
        ScriptFileInvalidError,
      );
    },
  );

  it("fails the action when clicking the element opens no file chooser", async () => {
    const project = await importOrdersProject(
      IMPORT_ORDERS_ENTRIES.with(1, {
        ...(IMPORT_ORDERS_ENTRIES[1] as HandWrittenStepEntry),
        actions: [
          {
            kind: "upload",
            locator: { role: "heading", name: "Import orders" },
            file: "upload-files/orders.csv",
          },
        ],
      }),
    );
    const report = await replayWithoutLlm([project.specPath("import-orders")]);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure).toMatchObject({
      kind: "action-failed",
      message: expect.stringContaining("filechooser"),
    });
  });
});

describe("discovering an upload", () => {
  it("saves the upload, replays it, and never sends the file's contents to the LLM", async () => {
    const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 2000 });
    const { report, requests } = await discoverWithFakeLlm(
      project,
      replyWithEntries(IMPORT_ORDERS_ENTRIES),
    );
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "discovered",
      "discovered",
      "discovered",
    ]);
    const saved = JSON.parse(await project.readScriptText("import-orders"));
    expect(saved.steps[1].actions).toEqual(IMPORT_ORDERS_ENTRIES[1]?.actions);
    expect(saved.steps[2].actions).toEqual(IMPORT_ORDERS_ENTRIES[2]?.actions);
    const everythingSent = requests
      .map((request) => `${request.systemPrompt}\n${request.prompt}`)
      .join("\n");
    for (const fileName of await readdir(join(project.projectDirectory, "upload-files"))) {
      const contents = await readFile(
        join(project.projectDirectory, "upload-files", fileName),
        "utf8",
      );
      for (const line of contents.split("\n").filter((row) => row.trim() !== "")) {
        expect(everythingSent).not.toContain(line);
      }
    }
    const replay = await replayWithoutLlm([project.specPath("import-orders")], true);
    expect(replay.exitCode).toBe(0);
  });

  it("rejects an LLM that chooses a file the step does not name, and uploads nothing", async () => {
    const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 2000 });
    const { report, requests } = await discoverWithFakeLlm(
      project,
      replyWithEntries(withOrdersUploadOf("upload-files/returns.csv")),
    );
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure?.kind).toBe("could-not-interpret");
    expect(report.specs[0]?.steps[1]?.failure?.message).toMatch(/the step does not name that file/);
    expect(requests.at(-1)?.prompt).toMatch(/YOUR PREVIOUS REPLY WAS NOT ACCEPTED/);
    expect(requests.at(-1)?.prompt).not.toMatch(/read from returns\.csv/);
    expect(JSON.parse(await project.readScriptText("import-orders")).steps).toHaveLength(1);
  });

  it("stops as an environment error when the file the step names does not exist", async () => {
    const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 2000 });
    await rm(join(project.projectDirectory, "upload-files/orders.csv"));
    const { report } = await discoverWithFakeLlm(project, replyWithEntries(IMPORT_ORDERS_ENTRIES));
    expect(report.exitCode).toBe(3);
    expect(report.specs[0]?.environmentError).toMatch(
      /Upload file not found: upload-files\/orders\.csv/,
    );
  });
});

describe("the committed example scripts", () => {
  it("all replay with no LLM under --strict and are left byte for byte as committed", async () => {
    const project = await createRunnerTestProject({
      ...fixtureApp,
      withCommittedExampleScripts: true,
    });
    await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", true);
    const specNames = (await readdir(committedExampleSpecsDirectory))
      .filter((fileName) => fileName.endsWith(".md"))
      .map((fileName) => fileName.replace(/\.md$/, ""));
    expect(specNames).toHaveLength(6);
    const report = await replayWithoutLlm([join(project.projectDirectory, "specs")], true);
    expect(report.exitCode).toBe(0);
    expect(report.summary).toMatchObject({ specs: 6, specsPassed: 6, llmCalls: 0 });
    for (const specName of specNames) {
      expect(await project.readScriptText(specName)).toBe(
        await readFile(join(committedExampleSpecsDirectory, `${specName}.script.json`), "utf8"),
      );
    }
  });
});
