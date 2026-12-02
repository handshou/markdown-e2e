import { readFile, writeFile } from "node:fs/promises";
import {
  createPlaywrightSnapshotFinder,
  ELEMENT_FINDER_SYSTEM_PROMPT,
  parseStepPlanOutput,
  STEP_PLAN_JSON_SCHEMA,
} from "@markdown-e2e/element-finder";
import {
  createScriptedFakeLlmProvider,
  meterLlmProviderCalls,
  type ScriptedLlmReply,
  type StructuredOutputRequest,
} from "@markdown-e2e/llm-provider";
import type { ElementLocator, ScriptCheck } from "@markdown-e2e/spec-format";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
import { describeScriptCheck, evaluateScriptCheck } from "./script-check-replay.ts";
import { createStepInterpreterForRun } from "./step-interpreter-for-run.ts";

const PAGE_WITH_DISABLED_AND_ENABLED_ELEMENTS = `
  <button disabled>Place order</button>
  <button>Save basket</button>
  <button aria-disabled="true">Apply voucher</button>
  <button aria-disabled="false">Remove voucher</button>
  <fieldset disabled>
    <legend>Delivery</legend>
    <button>Change address</button>
    <label>Postcode <input type="text" /></label>
  </fieldset>
  <button disabled>Duplicate</button>
  <button disabled>Duplicate</button>
  <button disabled hidden>Unseen</button>
  <button id="late" disabled>Pay later</button>
  <button id="closing">Close shop</button>
`;

const SHORT_WAIT_MS = 300;

let browser: Browser;
let page: Page;
let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.setContent(PAGE_WITH_DISABLED_AND_ENABLED_ELEMENTS);
  fixtureApp = await startFixtureAppServerWithOwnSwitches();
});

afterAll(async () => {
  await browser.close();
  await fixtureApp.stop();
});

function stateCheck(kind: "disabled" | "enabled", locator: ElementLocator): ScriptCheck {
  return { kind, expectation: 1, locator };
}

function button(name: string): ElementLocator {
  return { role: "button", name };
}

describe("evaluating disabled and enabled checks", () => {
  it.each([
    ["a disabled attribute", button("Place order")],
    ['aria-disabled="true"', button("Apply voucher")],
    ["a disabled fieldset around a button", button("Change address")],
    ["a disabled fieldset around a field", { role: "textbox", name: "Postcode" }],
  ])("treats an element with %s as disabled", async (_description, locator) => {
    expect(await evaluateScriptCheck(page, stateCheck("disabled", locator), SHORT_WAIT_MS)).toEqual(
      { holds: true },
    );
    expect(await evaluateScriptCheck(page, stateCheck("enabled", locator), SHORT_WAIT_MS)).toEqual({
      holds: false,
      observed: "the element was disabled",
    });
  });

  it.each([
    ["no disabled attribute", button("Save basket")],
    ['aria-disabled="false"', button("Remove voucher")],
  ])("treats an element with %s as enabled", async (_description, locator) => {
    expect(await evaluateScriptCheck(page, stateCheck("enabled", locator), SHORT_WAIT_MS)).toEqual({
      holds: true,
    });
    expect(await evaluateScriptCheck(page, stateCheck("disabled", locator), SHORT_WAIT_MS)).toEqual(
      { holds: false, observed: "the element was enabled" },
    );
  });

  it.each(["disabled", "enabled"] as const)(
    "fails a %s check unless exactly one visible element matches",
    async (kind) => {
      expect(
        await evaluateScriptCheck(page, stateCheck(kind, button("Duplicate")), SHORT_WAIT_MS),
      ).toEqual({
        holds: false,
        observed: "2 visible element(s) matched, and exactly one is needed",
      });
      for (const name of ["Unseen", "Not on the page"]) {
        expect(
          await evaluateScriptCheck(page, stateCheck(kind, button(name)), SHORT_WAIT_MS),
        ).toEqual({
          holds: false,
          observed: "0 visible element(s) matched, and exactly one is needed",
        });
      }
    },
  );

  it("waits for an element to become enabled, and for one to become disabled", async () => {
    await page.evaluate(() => {
      setTimeout(() => {
        (document.getElementById("late") as HTMLButtonElement).disabled = false;
        (document.getElementById("closing") as HTMLButtonElement).disabled = true;
      }, 400);
    });
    const [becameEnabled, becameDisabled] = await Promise.all([
      evaluateScriptCheck(page, stateCheck("enabled", button("Pay later")), 5000),
      evaluateScriptCheck(page, stateCheck("disabled", button("Close shop")), 5000),
    ]);
    expect(becameEnabled).toEqual({ holds: true });
    expect(becameDisabled).toEqual({ holds: true });
  });

  it("describes the checks in the report's words", () => {
    expect(describeScriptCheck(stateCheck("disabled", button("Place order")))).toBe(
      'button "Place order" is disabled',
    );
    expect(describeScriptCheck(stateCheck("enabled", button("Place order")))).toBe(
      'button "Place order" is enabled',
    );
  });
});

describe("the plan the LLM is asked for", () => {
  it("offers disabled and enabled as check kinds and accepts them in a reply", () => {
    expect(STEP_PLAN_JSON_SCHEMA.properties.checks.items.properties.kind.enum).toEqual(
      expect.arrayContaining(["disabled", "enabled"]),
    );
    const checks = [
      stateCheck("disabled", button("Place order")),
      stateCheck("enabled", button("Save basket")),
    ];
    expect(parseStepPlanOutput({ actions: [], needsAnotherLook: false, checks })).toEqual({
      usable: true,
      proposal: { actions: [], needsAnotherLook: false, checks },
    });
    expect(
      parseStepPlanOutput({
        actions: [],
        needsAnotherLook: false,
        checks: [{ kind: "disabled", expectation: 1 }],
      }).usable,
    ).toBe(false);
  });

  it("tells the LLM when each kind is needed and that visible will not do", () => {
    expect(ELEMENT_FINDER_SYSTEM_PROMPT).toMatch(/cannot be clicked, use "disabled"/);
    expect(ELEMENT_FINDER_SYSTEM_PROMPT).toMatch(/can be clicked, use "enabled"/);
    expect(ELEMENT_FINDER_SYSTEM_PROMPT).toMatch(/"is no longer disabled" needs "enabled"/);
    expect(ELEMENT_FINDER_SYSTEM_PROMPT).toMatch(/Never use "visible" for these/);
  });
});

const PLACE_AN_ORDER = "place-an-order";
const placeAnOrderEntries = HAND_WRITTEN_EXAMPLE_SCRIPTS[PLACE_AN_ORDER] as HandWrittenStepEntry[];
const PLACE_AN_ORDER_STEP_TEXTS = [
  'Open the product list and click "Green bowl".',
  'Click "Add to basket".',
  "Go to the basket.",
  'Tick "I agree to the terms".',
];
const EXPECT_DISABLED = 'Expect: the button "Place order" is disabled.';
const EXPECT_ENABLED = 'Expect: the button "Place order" is enabled.';
const placeOrderButton = button("Place order");

function entriesWithStepReplaced(
  stepIndex: number,
  replacement: Partial<HandWrittenStepEntry>,
): HandWrittenStepEntry[] {
  return placeAnOrderEntries.with(stepIndex, {
    ...(placeAnOrderEntries[stepIndex] as HandWrittenStepEntry),
    ...replacement,
  });
}

async function placeAnOrderProject(
  rewordSpec: (markdown: string) => string = (markdown) => markdown,
): Promise<RunnerTestProject> {
  const project = await createRunnerTestProject({ ...fixtureApp, elementTimeoutMs: 1500 });
  const markdown = await readFile(project.specPath(PLACE_AN_ORDER), "utf8");
  expect(markdown).toContain(EXPECT_DISABLED);
  expect(markdown).toContain(EXPECT_ENABLED);
  await project.writeSpec(PLACE_AN_ORDER, rewordSpec(markdown));
  return project;
}

async function replayPlaceAnOrderWithoutLlm(project: RunnerTestProject): Promise<RunReport> {
  const { report } = await runMarkdownE2e(
    {
      specArguments: [project.specPath(PLACE_AN_ORDER)],
      noLlm: true,
      headed: false,
      strict: true,
      shellEnvironment: {},
    },
    createStepInterpreterForRun,
  );
  return report;
}

function readStepTextFromPrompt(prompt: string): string {
  return /^STEP\n {2}(.*)$/m.exec(prompt)?.[1] ?? "";
}

function replyWithEntries(entries: readonly HandWrittenStepEntry[]): ScriptedLlmReply {
  return (request) => {
    const entry =
      entries[PLACE_AN_ORDER_STEP_TEXTS.indexOf(readStepTextFromPrompt(request.prompt))];
    if (!entry) throw new Error(`No scripted reply for: ${readStepTextFromPrompt(request.prompt)}`);
    const alreadyActed = !request.prompt.includes("ALREADY PERFORMED\n  (none)");
    return {
      actions: alreadyActed ? [] : entry.actions,
      needsAnotherLook: false,
      checks: entry.checks,
    };
  };
}

async function discoverPlaceAnOrder(
  project: RunnerTestProject,
  reply: ScriptedLlmReply,
): Promise<{ report: RunReport; requests: StructuredOutputRequest[] }> {
  const fake = createScriptedFakeLlmProvider(reply);
  const llmProvider = meterLlmProviderCalls(fake);
  const { report } = await runMarkdownE2e(
    {
      specArguments: [project.specPath(PLACE_AN_ORDER)],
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

function listPromptsForStep(requests: readonly StructuredOutputRequest[], stepText: string) {
  return requests
    .map((request) => request.prompt)
    .filter((prompt) => readStepTextFromPrompt(prompt) === stepText);
}

describe("replaying saved disabled and enabled checks with no LLM", () => {
  it("passes a button that is disabled until a box is ticked, then enabled", async () => {
    const project = await placeAnOrderProject();
    await project.writeHandWrittenScript(PLACE_AN_ORDER, placeAnOrderEntries);
    const report = await replayPlaceAnOrderWithoutLlm(project);
    expect(report.exitCode).toBe(0);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "passed",
      "passed",
      "passed",
    ]);
  });

  it("fails an enabled check on a button that is still disabled, and says what it saw", async () => {
    const project = await placeAnOrderProject();
    await project.writeHandWrittenScript(
      PLACE_AN_ORDER,
      entriesWithStepReplaced(3, { actions: [] }),
    );
    const report = await replayPlaceAnOrderWithoutLlm(project);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[3]?.failure).toMatchObject({
      kind: "expectation-not-met",
      pageCondition: "settled",
    });
    expect(report.specs[0]?.steps[3]?.failure?.message).toContain(
      'Checked that button "Place order" is enabled, but the element was disabled.',
    );
  });

  it("fails a disabled check on a button that is enabled, and says what it saw", async () => {
    const project = await placeAnOrderProject((markdown) =>
      markdown.replace(EXPECT_ENABLED, EXPECT_DISABLED),
    );
    await project.writeHandWrittenScript(
      PLACE_AN_ORDER,
      entriesWithStepReplaced(3, { checks: [stateCheck("disabled", placeOrderButton)] }),
    );
    const report = await replayPlaceAnOrderWithoutLlm(project);
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[3]?.failure?.message).toContain(
      'Checked that button "Place order" is disabled, but the element was enabled.',
    );
  });

  it.each([
    ["a visible check", { kind: "visible", expectation: 1, locator: placeOrderButton }],
    ["the opposite check", stateCheck("enabled", placeOrderButton)],
  ] as const)(
    "refuses %s saved for an expectation that says disabled, and runs nothing",
    async (_description, check) => {
      const project = await placeAnOrderProject();
      await project.writeHandWrittenScript(
        PLACE_AN_ORDER,
        entriesWithStepReplaced(2, { checks: [check] }),
      );
      const report = await replayPlaceAnOrderWithoutLlm(project);
      expect(report.exitCode).toBe(1);
      expect(report.specs[0]?.steps[2]?.failure?.kind).toBe(
        "saved-check-does-not-match-expectation",
      );
      expect(report.specs[0]?.steps[2]?.failure?.message).toContain(
        'needs a check of kind "disabled"',
      );
    },
  );
});

describe("discovering a step that expects a disabled or an enabled element", () => {
  it("saves the disabled and enabled checks, and the script then replays", async () => {
    const project = await placeAnOrderProject();
    const { report } = await discoverPlaceAnOrder(project, replyWithEntries(placeAnOrderEntries));
    expect(report.exitCode).toBe(0);
    const saved = JSON.parse(await project.readScriptText(PLACE_AN_ORDER)) as {
      steps: { checks: ScriptCheck[] }[];
    };
    expect(saved.steps[2]?.checks).toEqual([stateCheck("disabled", placeOrderButton)]);
    expect(saved.steps[3]?.checks).toEqual([stateCheck("enabled", placeOrderButton)]);
    expect((await replayPlaceAnOrderWithoutLlm(project)).exitCode).toBe(0);
  });

  it("refuses an LLM that offers a visible check for a disabled button, twice, and saves nothing for the step", async () => {
    const project = await placeAnOrderProject();
    const { report, requests } = await discoverPlaceAnOrder(
      project,
      replyWithEntries(
        entriesWithStepReplaced(2, {
          checks: [{ kind: "visible", expectation: 1, locator: placeOrderButton }],
        }),
      ),
    );
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps[2]?.failure?.kind).toBe("could-not-interpret");
    const prompts = listPromptsForStep(requests, "Go to the basket.");
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('it needs a check of kind "disabled"');
    const saved = JSON.parse(await project.readScriptText(PLACE_AN_ORDER)) as { steps: unknown[] };
    expect(saved.steps).toHaveLength(2);
  });

  it.each([
    ["is disabled", "is not enabled", "disabled"],
    ["is disabled", "is no longer disabled", "enabled"],
  ])(
    'refuses the opposite kind when "%s" is reworded as "%s"',
    async (oldWords, newWords, neededKind) => {
      const oppositeKind = neededKind === "disabled" ? "enabled" : "disabled";
      const project = await placeAnOrderProject((markdown) =>
        markdown.replace(`"Place order" ${oldWords}.`, `"Place order" ${newWords}.`),
      );
      const { report, requests } = await discoverPlaceAnOrder(
        project,
        replyWithEntries(
          entriesWithStepReplaced(2, { checks: [stateCheck(oppositeKind, placeOrderButton)] }),
        ),
      );
      expect(report.exitCode).toBe(1);
      expect(report.specs[0]?.steps[2]?.failure?.kind).toBe("could-not-interpret");
      expect(listPromptsForStep(requests, "Go to the basket.")[1]).toContain(
        `it needs a check of kind "${neededKind}"`,
      );
    },
  );

  it("fails with exit 1 and writes nothing when the expectation says the opposite of the page", async () => {
    const project = await placeAnOrderProject((markdown) =>
      markdown.replace(EXPECT_DISABLED, EXPECT_ENABLED),
    );
    const honestEntries = entriesWithStepReplaced(2, {
      checks: [stateCheck("enabled", placeOrderButton)],
    });
    await project.writeHandWrittenScript(PLACE_AN_ORDER, honestEntries);
    const fullScript = JSON.parse(await project.readScriptText(PLACE_AN_ORDER)) as {
      steps: unknown[];
    };
    const scriptWithFirstTwoSteps = JSON.stringify({
      ...fullScript,
      steps: fullScript.steps.slice(0, 2),
    });
    await writeFile(project.scriptPath(PLACE_AN_ORDER), scriptWithFirstTwoSteps);
    const { report } = await discoverPlaceAnOrder(project, replyWithEntries(honestEntries));
    expect(report.exitCode).toBe(1);
    expect(report.specs[0]?.steps.map((step) => step.status)).toEqual([
      "passed",
      "passed",
      "failed",
      "not-run",
    ]);
    expect(report.specs[0]?.steps[2]?.failure).toMatchObject({ kind: "expectation-not-met" });
    expect(report.specs[0]?.steps[2]?.failure?.message).toContain(
      'Checked that button "Place order" is enabled, but the element was disabled.',
    );
    expect(await project.readScriptText(PLACE_AN_ORDER)).toBe(scriptWithFirstTwoSteps);
  });
});
