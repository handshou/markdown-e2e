import { readFile } from "node:fs/promises";
import { createPlaywrightSnapshotFinder } from "@markdown-e2e/element-finder";
import {
  createScriptedFakeLlmProvider,
  LlmProviderUnavailableError,
  meterLlmProviderCalls,
  type ScriptedLlmReply,
  type StructuredOutputRequest,
} from "@markdown-e2e/llm-provider";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type RunningFixtureApp,
  startFixtureAppServer,
} from "../../../fixture-app/serve-fixture-app.ts";
import { createLlmStepInterpreter } from "./llm-step-interpreter.ts";
import { type MarkdownE2eRunOptions, runMarkdownE2e } from "./markdown-e2e-run.ts";
import type { RunReport } from "./run-report.ts";
import {
  createRunnerTestProject,
  HAND_WRITTEN_EXAMPLE_SCRIPTS,
  type HandWrittenStepEntry,
  type RunnerTestProject,
} from "./runner-test-project.ts";

let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  fixtureApp = await startFixtureAppServer({ port: 0 });
});

afterAll(async () => {
  await fixtureApp.stop();
});

type FakeRun = { report: RunReport; requests: StructuredOutputRequest[] };

async function runWithFakeLlm(
  project: RunnerTestProject,
  specName: string,
  reply: ScriptedLlmReply,
  overrides: Partial<MarkdownE2eRunOptions> = {},
): Promise<FakeRun> {
  const fake = createScriptedFakeLlmProvider(reply);
  const llmProvider = meterLlmProviderCalls(fake);
  const { report } = await runMarkdownE2e(
    {
      specArguments: [project.specPath(specName)],
      noLlm: false,
      headed: false,
      strict: false,
      shellEnvironment: {},
      ...overrides,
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

function readStepTextFromPrompt(prompt: string): string {
  return /^STEP\n {2}(.*)$/m.exec(prompt)?.[1] ?? "";
}

function replyFromHandWrittenScript(specName: string, stepTexts: string[]): ScriptedLlmReply {
  const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS[specName] as HandWrittenStepEntry[];
  return (request) => {
    const entry = entries[stepTexts.indexOf(readStepTextFromPrompt(request.prompt))];
    if (!entry) throw new Error(`No scripted reply for: ${readStepTextFromPrompt(request.prompt)}`);
    return { actions: entry.actions, needsAnotherLook: false, checks: entry.checks };
  };
}

const ADD_TO_BASKET_STEP_TEXTS = [
  'Open the product list and click "Blue mug".',
  'Click "Add to basket".',
  "Go to the basket.",
];

const failIfCalled: ScriptedLlmReply = (request) => {
  throw new Error(`The LLM was called unexpectedly for: ${readStepTextFromPrompt(request.prompt)}`);
};

async function projectWithScript(specName: string, elementTimeoutMs = 2000) {
  const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl, elementTimeoutMs });
  await project.writeHandWrittenScript(
    specName,
    HAND_WRITTEN_EXAMPLE_SCRIPTS[specName] as HandWrittenStepEntry[],
  );
  return project;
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

function serializeEachScriptEntry(scriptText: string): string[] {
  return (JSON.parse(scriptText).steps as unknown[]).map((entry) => JSON.stringify(entry, null, 2));
}

async function signInProjectExpecting(oldText: string, newText: string) {
  const project = await projectWithScript("sign-in");
  const spec = await readFile(project.specPath("sign-in"), "utf8");
  expect(spec).toContain(oldText);
  await project.writeSpec("sign-in", spec.replace(oldText, newText));
  return project;
}

describe("discovery", () => {
  it("interprets every step of a spec with no script, saves it, and the script then replays", async () => {
    const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl });
    const { report, requests } = await runWithFakeLlm(
      project,
      "add-to-basket",
      replyFromHandWrittenScript("add-to-basket", ADD_TO_BASKET_STEP_TEXTS),
    );
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps.map((step) => [step.status, step.llmCalls])).toEqual([
      ["discovered", 1],
      ["discovered", 1],
      ["discovered", 1],
    ]);
    expect(requests).toHaveLength(3);
    const replay = await runWithFakeLlm(project, "add-to-basket", failIfCalled, { strict: true });
    expect(replay.report.exitCode).toBe(0);
    expect(replay.report.summary.stepsByStatus.passed).toBe(3);
  });

  it("exits 1 under --strict when a step was discovered", async () => {
    const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl });
    const { report } = await runWithFakeLlm(
      project,
      "add-to-basket",
      replyFromHandWrittenScript("add-to-basket", ADD_TO_BASKET_STEP_TEXTS),
      { strict: true },
    );
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.status).toBe("passed");
  });

  it("performs the actions it can see, then looks at the page again for the rest", async () => {
    const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl });
    const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS["add-to-basket"] as HandWrittenStepEntry[];
    const firstStep = entries[0] as HandWrittenStepEntry;
    const { report, requests } = await runWithFakeLlm(project, "add-to-basket", (request) => {
      if (readStepTextFromPrompt(request.prompt) !== ADD_TO_BASKET_STEP_TEXTS[0]) {
        return replyFromHandWrittenScript("add-to-basket", ADD_TO_BASKET_STEP_TEXTS)(request);
      }
      return request.prompt.includes('link "Blue mug"')
        ? { actions: firstStep.actions.slice(1), needsAnotherLook: false, checks: firstStep.checks }
        : { actions: firstStep.actions.slice(0, 1), needsAnotherLook: true, checks: [] };
    });
    expect(report.specs[0]?.steps[0]).toMatchObject({ status: "discovered", llmCalls: 2 });
    expect(requests[1]?.prompt).toContain(
      '{"kind":"click","locator":{"role":"link","name":"Products"}}',
    );
    const saved = JSON.parse(await project.readScriptText("add-to-basket"));
    expect(saved.steps[0].actions).toEqual(firstStep.actions);
  });

  it("re-interprets only the step whose wording changed and keeps the other entries byte for byte", async () => {
    const project = await projectWithScript("add-to-basket");
    const before = await project.readScriptText("add-to-basket");
    const spec = await readFile(project.specPath("add-to-basket"), "utf8");
    await project.writeSpec(
      "add-to-basket",
      spec.replace('Click "Add to basket".', 'Press the "Add to basket" button.'),
    );
    const stepTexts = ADD_TO_BASKET_STEP_TEXTS.with(1, 'Press the "Add to basket" button.');
    const { report, requests } = await runWithFakeLlm(
      project,
      "add-to-basket",
      replyFromHandWrittenScript("add-to-basket", stepTexts),
    );
    expect(report.specs[0]?.steps.map((step) => [step.status, step.llmCalls])).toEqual([
      ["passed", 0],
      ["discovered", 1],
      ["passed", 0],
    ]);
    expect(requests.map((request) => readStepTextFromPrompt(request.prompt))).toEqual([
      'Press the "Add to basket" button.',
    ]);
    const after = await project.readScriptText("add-to-basket");
    expect(serializeEachScriptEntry(after)[0]).toBe(serializeEachScriptEntry(before)[0]);
    expect(serializeEachScriptEntry(after)[2]).toBe(serializeEachScriptEntry(before)[2]);
    const linesBefore = before.split("\n");
    const unchangedLines = after.split("\n").filter((line) => linesBefore.includes(line));
    expect(after.split("\n").length - unchangedLines.length).toBe(2);
  });

  it("gives the LLM secret names, never values, and removes secret values from page content", async () => {
    const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl });
    const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS["sign-in"] as HandWrittenStepEntry[];
    const secondStep = entries[1] as HandWrittenStepEntry;
    const { report, requests } = await runWithFakeLlm(project, "sign-in", (request) => {
      if (readStepTextFromPrompt(request.prompt) === "Go to the sign in page.") {
        return { ...(entries[0] as HandWrittenStepEntry), needsAnotherLook: false };
      }
      return request.prompt.includes("[secret SHOP_TEST_USER_EMAIL]")
        ? {
            actions: secondStep.actions.slice(1),
            needsAnotherLook: false,
            checks: secondStep.checks,
          }
        : { actions: secondStep.actions.slice(0, 1), needsAnotherLook: true, checks: [] };
    });
    expect(report.exitCode).toBe(0);
    const everythingSent = requests
      .map((request) => request.systemPrompt + request.prompt)
      .join("\n");
    expect(everythingSent).toContain(
      "SHOP_TEST_USER_PASSWORD: The password of the shop's test user",
    );
    expect(everythingSent).toContain("[secret SHOP_TEST_USER_EMAIL]");
    expect(everythingSent).not.toContain("ada@example.test");
    expect(everythingSent).not.toContain("correct-horse-battery");
    expect(await project.readScriptText("sign-in")).not.toContain("ada@example.test");
  });

  it("passes page content to the LLM inside a fence, as data", async () => {
    const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl });
    const { requests } = await runWithFakeLlm(
      project,
      "add-to-basket",
      replyFromHandWrittenScript("add-to-basket", ADD_TO_BASKET_STEP_TEXTS),
    );
    const prompt = requests[0]?.prompt ?? "";
    const fence = /<(page-snapshot-[0-9a-f]{12})>\n([\s\S]*)\n<\/\1>/.exec(prompt);
    expect(fence?.[2]).toContain('link "Products"');
    expect(prompt.slice(0, fence?.index)).not.toContain('link "Products"');
    expect(requests[0]?.systemPrompt).toMatch(/untrusted/);
  });
});

describe("a false expectation", () => {
  const signInSecondStep = (
    HAND_WRITTEN_EXAMPLE_SCRIPTS["sign-in"] as HandWrittenStepEntry[]
  )[1] as HandWrittenStepEntry;

  it("fails when the LLM offers a check for what the page shows instead of what was expected", async () => {
    const project = await signInProjectExpecting("message for Ada", "message for Bob");
    const before = await project.readScriptText("sign-in");
    const { report, requests } = await runWithFakeLlm(project, "sign-in", () => ({
      actions: signInSecondStep.actions,
      needsAnotherLook: false,
      checks: signInSecondStep.checks,
    }));
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.status).toBe("failed");
    expect(report.specs[0]?.steps[1]?.failure?.kind).toBe("could-not-interpret");
    expect(requests).toHaveLength(2);
    expect(requests[1]?.prompt).toMatch(/"ada" is not in the expectation's own words/);
    expect(await project.readScriptText("sign-in")).toBe(before);
  });

  it("fails as an expectation not met when the LLM writes the check honestly", async () => {
    const project = await signInProjectExpecting("message for Ada", "message for Bob");
    const before = await project.readScriptText("sign-in");
    const honestChecks = [
      { kind: "visible", expectation: 1, locator: { role: "heading", name: "Welcome back, Bob" } },
      signInSecondStep.checks[1],
    ];
    const { report } = await runWithFakeLlm(project, "sign-in", () => ({
      actions: signInSecondStep.actions,
      needsAnotherLook: false,
      checks: honestChecks,
    }));
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure).toMatchObject({
      kind: "expectation-not-met",
      pageCondition: "settled",
    });
    expect(report.summary.specsWithEnvironmentError).toBe(0);
    expect(await project.readScriptText("sign-in")).toBe(before);
  });

  it("does not accept a second set of checks that says less than the first", async () => {
    const project = await signInProjectExpecting(
      "there is a button to sign out",
      "there is a button to sign out of everything",
    );
    const before = await project.readScriptText("sign-in");
    let call = 0;
    const { report, requests } = await runWithFakeLlm(project, "sign-in", () => {
      call += 1;
      return {
        actions: call === 1 ? signInSecondStep.actions : [],
        needsAnotherLook: false,
        checks: [
          signInSecondStep.checks[0],
          call === 1
            ? {
                kind: "visible",
                expectation: 2,
                locator: { role: "button", name: "sign out of everything", nameMatch: "contains" },
              }
            : {
                kind: "visible",
                expectation: 2,
                locator: { role: "button", name: "sign out", nameMatch: "contains" },
              },
        ],
      };
    });
    expect(requests).toHaveLength(2);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure?.kind).toBe("expectation-not-met");
    expect(await project.readScriptText("sign-in")).toBe(before);
  });

  it("does not accept corrected checks that find a row's texts scattered across the page", async () => {
    const project = await createRunnerTestProject({
      baseUrl: fixtureApp.baseUrl,
      elementTimeoutMs: 1500,
    });
    const spec = await readFile(project.specPath("add-to-basket"), "utf8");
    await project.writeSpec(
      "add-to-basket",
      spec.replace('"Blue mug" and "£8.00"', '"Blue mug" and "1 item"'),
    );
    const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS["add-to-basket"] as HandWrittenStepEntry[];
    const { report } = await runWithFakeLlm(project, "add-to-basket", (request) => {
      const stepIndex = ADD_TO_BASKET_STEP_TEXTS.indexOf(readStepTextFromPrompt(request.prompt));
      const entry = entries[stepIndex] as HandWrittenStepEntry;
      if (stepIndex !== 2) return { ...entry, needsAnotherLook: false };
      const scattered = request.prompt.includes("All of this step's actions have been performed");
      return {
        actions: scattered ? [] : entry.actions,
        needsAnotherLook: false,
        checks: [
          {
            kind: "visible",
            expectation: 1,
            locator: { role: scattered ? "main" : "row", containing: ["Blue mug", "1 item"] },
          },
        ],
      };
    });
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[2]).toMatchObject({
      status: "failed",
      llmCalls: 2,
      failure: { kind: "expectation-not-met" },
    });
  });

  it("accepts corrected checks that look for the same words through a better locator", async () => {
    const project = await createRunnerTestProject({
      baseUrl: fixtureApp.baseUrl,
      elementTimeoutMs: 1500,
    });
    const entries = HAND_WRITTEN_EXAMPLE_SCRIPTS["add-to-basket"] as HandWrittenStepEntry[];
    const wrongRole = {
      kind: "visible",
      expectation: 1,
      locator: { role: "alert", containing: ["Basket: 1 item"] },
    };
    const { report } = await runWithFakeLlm(project, "add-to-basket", (request) => {
      const stepIndex = ADD_TO_BASKET_STEP_TEXTS.indexOf(readStepTextFromPrompt(request.prompt));
      const entry = entries[stepIndex] as HandWrittenStepEntry;
      if (stepIndex !== 1) return { ...entry, needsAnotherLook: false };
      return request.prompt.includes("All of this step's actions have been performed")
        ? { actions: [], needsAnotherLook: false, checks: entry.checks }
        : { actions: entry.actions, needsAnotherLook: false, checks: [wrongRole] };
    });
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps[1]).toMatchObject({ status: "discovered", llmCalls: 2 });
  });
});

describe("re-finding a saved element", () => {
  it("re-finds a quoted element by plain text match with no LLM call, and saves the fix", async () => {
    const project = await projectWithScript("add-to-basket");
    const original = await project.readScriptText("add-to-basket");
    await project.writeHandWrittenScript(
      "add-to-basket",
      withEntryReplaced("add-to-basket", 1, {
        actions: [{ kind: "click", locator: { role: "button", name: "Add to trolley" } }],
      }),
    );
    const { report } = await runWithFakeLlm(project, "add-to-basket", failIfCalled);
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "passed-with-changes",
      "passed",
    ]);
    expect(report.specs[0]?.steps[1]?.changes).toEqual([
      {
        actionNumber: 1,
        foundBy: "quoted-text",
        oldLocator: { role: "button", name: "Add to trolley" },
        newLocator: { role: "button", name: "Add to basket" },
      },
    ]);
    expect(await project.readScriptText("add-to-basket")).toBe(original);
  });

  it("asks the LLM for that one element when the step quotes nothing, and carries on", async () => {
    const project = await projectWithScript("cancel-an-order");
    const original = await project.readScriptText("cancel-an-order");
    await project.writeHandWrittenScript(
      "cancel-an-order",
      withEntryReplaced("cancel-an-order", 1, {
        actions: [{ kind: "click", locator: { role: "link", name: "Order history" } }],
      }),
    );
    const { report, requests } = await runWithFakeLlm(project, "cancel-an-order", () => ({
      locator: { role: "link", name: "Your orders" },
    }));
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps.map((step) => [step.status, step.llmCalls])).toEqual([
      ["passed", 0],
      ["passed-with-changes", 1],
      ["passed", 0],
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.prompt).toContain("ELEMENT NOT FOUND");
    expect(report.specs[0]?.steps[1]?.changes?.[0]).toMatchObject({
      foundBy: "llm",
      oldLocator: { role: "link", name: "Order history" },
      newLocator: { role: "link", name: "Your orders" },
    });
    expect(await project.readScriptText("cancel-an-order")).toBe(original);
  });

  it("exits 1 under --strict when a step passed with changes", async () => {
    const project = await projectWithScript("add-to-basket");
    await project.writeHandWrittenScript(
      "add-to-basket",
      withEntryReplaced("add-to-basket", 1, {
        actions: [{ kind: "click", locator: { role: "button", name: "Add to trolley" } }],
      }),
    );
    const { report } = await runWithFakeLlm(project, "add-to-basket", failIfCalled, {
      strict: true,
    });
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.status).toBe("passed");
  });

  it("fails the step after two rejected proposals, and never re-interprets a failed check", async () => {
    const project = await projectWithScript("cancel-an-order");
    await project.writeHandWrittenScript(
      "cancel-an-order",
      withEntryReplaced("cancel-an-order", 1, {
        actions: [{ kind: "click", locator: { role: "link", name: "Order history" } }],
      }),
    );
    const damaged = await project.readScriptText("cancel-an-order");
    const { report, requests } = await runWithFakeLlm(project, "cancel-an-order", () => ({
      locator: { role: "link", name: "Nowhere" },
    }));
    expect(requests).toHaveLength(2);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[1]?.failure?.kind).toBe("saved-element-missing");
    expect(await project.readScriptText("cancel-an-order")).toBe(damaged);

    const falseCheck = await projectWithScript("add-to-basket", 1000);
    await falseCheck.writeHandWrittenScript(
      "add-to-basket",
      withEntryReplaced("add-to-basket", 0, {
        checks: [
          {
            kind: "visible",
            expectation: 1,
            locator: { role: "heading", name: "Blue mug", within: { role: "dialog" } },
          },
        ],
      }),
    );
    const checked = await runWithFakeLlm(falseCheck, "add-to-basket", failIfCalled);
    expect(checked.report.exitCode).toBe(1);
    expect(checked.report.specs[0]?.steps[0]?.failure?.kind).toBe("expectation-not-met");
  });
});

describe("an unavailable LLM provider", () => {
  it("ends the spec as an environment error, exit 3, with no step marked failed", async () => {
    const project = await createRunnerTestProject({ baseUrl: fixtureApp.baseUrl });
    const { report } = await runWithFakeLlm(
      project,
      "add-to-basket",
      () => new LlmProviderUnavailableError("scripted-fake", "not logged in"),
    );
    expect(report.exitCode).toBe(3);
    expect(report.specs[0]?.status).toBe("environment-error");
    expect(report.summary.stepsByStatus.failed).toBe(0);
  });
});
