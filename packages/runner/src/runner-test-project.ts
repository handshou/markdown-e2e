import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureShopSwitchCommand } from "../../../fixture-app/fixture-shop-switch.ts";
import {
  parseMarkdownSpec,
  type SavedStepEntry,
  SCRIPT_FILE_SCHEMA_VERSION,
  type ScriptAction,
  scriptPathForSpecPath,
  serializeScriptFile,
} from "@markdown-e2e/spec-format";

export type HandWrittenStepEntry = Pick<SavedStepEntry, "actions" | "checks">;

export type RunnerTestProject = {
  projectDirectory: string;
  specPath: (specName: string) => string;
  scriptPath: (specName: string) => string;
  readScriptText: (specName: string) => Promise<string>;
  writeSpec: (specName: string, markdown: string) => Promise<void>;
  writeHandWrittenScript: (specName: string, entries: HandWrittenStepEntry[]) => Promise<void>;
};

const examplesDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../../examples");

export const SIGN_IN_ACTIONS: ScriptAction[] = [
  { kind: "navigate", path: "/sign-in" },
  { kind: "fill", locator: { role: "textbox", name: "Email" }, secret: "SHOP_TEST_USER_EMAIL" },
  {
    kind: "fill",
    locator: { role: "textbox", name: "Password" },
    secret: "SHOP_TEST_USER_PASSWORD",
  },
  { kind: "click", locator: { role: "button", name: "Sign in" } },
];

export const HAND_WRITTEN_EXAMPLE_SCRIPTS: Record<string, HandWrittenStepEntry[]> = {
  "sign-in": [
    {
      actions: SIGN_IN_ACTIONS.slice(0, 1),
      checks: [{ kind: "visible", expectation: 1, locator: { role: "heading", name: "Sign in" } }],
    },
    {
      actions: SIGN_IN_ACTIONS.slice(1),
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "heading", name: "Welcome back, Ada" },
        },
        { kind: "visible", expectation: 2, locator: { role: "button", name: "Sign out" } },
      ],
    },
  ],
  "add-to-basket": [
    {
      actions: [
        { kind: "click", locator: { role: "link", name: "Products" } },
        { kind: "click", locator: { role: "link", name: "Blue mug" } },
      ],
      checks: [{ kind: "visible", expectation: 1, locator: { role: "heading", name: "Blue mug" } }],
    },
    {
      actions: [{ kind: "click", locator: { role: "button", name: "Add to basket" } }],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["Basket: 1 item"] },
        },
      ],
    },
    {
      actions: [{ kind: "click", locator: { role: "link", name: "Basket" } }],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "row", containing: ["Blue mug", "£8.00"] },
        },
      ],
    },
  ],
  "gift-wrap-the-basket": [
    {
      actions: [
        { kind: "click", locator: { role: "link", name: "Products" } },
        { kind: "click", locator: { role: "link", name: "Red teapot" } },
      ],
      checks: [
        { kind: "visible", expectation: 1, locator: { role: "heading", name: "Red teapot" } },
      ],
    },
    {
      actions: [{ kind: "click", locator: { role: "button", name: "Add to basket" } }],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["Basket: 1 item"] },
        },
      ],
    },
    {
      actions: [
        { kind: "click", locator: { role: "link", name: "Basket" } },
        { kind: "check", locator: { role: "checkbox", name: "Gift wrap" } },
      ],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["Gift wrap added"] },
        },
      ],
    },
  ],
  "place-an-order": [
    {
      actions: [
        { kind: "click", locator: { role: "link", name: "Products" } },
        { kind: "click", locator: { role: "link", name: "Green bowl" } },
      ],
      checks: [
        { kind: "visible", expectation: 1, locator: { role: "heading", name: "Green bowl" } },
      ],
    },
    {
      actions: [{ kind: "click", locator: { role: "button", name: "Add to basket" } }],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["Basket: 1 item"] },
        },
      ],
    },
    {
      actions: [{ kind: "click", locator: { role: "link", name: "Basket" } }],
      checks: [
        { kind: "disabled", expectation: 1, locator: { role: "button", name: "Place order" } },
      ],
    },
    {
      actions: [{ kind: "check", locator: { role: "checkbox", name: "I agree to the terms" } }],
      checks: [
        { kind: "enabled", expectation: 1, locator: { role: "button", name: "Place order" } },
      ],
    },
  ],
  "import-orders": [
    {
      actions: [{ kind: "click", locator: { role: "link", name: "Import" } }],
      checks: [
        { kind: "visible", expectation: 1, locator: { role: "heading", name: "Import orders" } },
      ],
    },
    {
      actions: [
        {
          kind: "upload",
          locator: { role: "button", name: "Orders file" },
          file: "upload-files/orders.csv",
        },
      ],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["3 orders were read from", "orders.csv"] },
        },
      ],
    },
    {
      actions: [
        {
          kind: "upload",
          locator: { role: "button", name: "returns file", nameMatch: "contains" },
          file: "upload-files/returns.csv",
        },
      ],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["2 returns were read from", "returns.csv"] },
        },
      ],
    },
  ],
  "cancel-an-order": [
    {
      actions: SIGN_IN_ACTIONS,
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "heading", name: "Welcome back", nameMatch: "contains" },
        },
      ],
    },
    {
      actions: [{ kind: "click", locator: { role: "link", name: "Your orders" } }],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "row", containing: ["1042", "Processing"] },
        },
      ],
    },
    {
      actions: [
        {
          kind: "click",
          locator: {
            role: "button",
            name: "Actions",
            within: { role: "row", containing: ["1042"] },
          },
        },
        { kind: "click", locator: { role: "menuitem", name: "Cancel order" } },
      ],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: { role: "status", containing: ["Order 1042 was cancelled"] },
        },
        {
          kind: "visible",
          expectation: 2,
          locator: { role: "row", containing: ["1042", "Cancelled"] },
        },
      ],
    },
  ],
};

export async function createRunnerTestProject(options: {
  baseUrl: string;
  switchesDirectory: string;
  elementTimeoutMs?: number;
  withCommittedExampleScripts?: boolean;
}): Promise<RunnerTestProject> {
  const projectDirectory = await mkdtemp(join(tmpdir(), "markdown-e2e-project-"));
  await cp(join(examplesDirectory, "specs"), join(projectDirectory, "specs"), {
    recursive: true,
    filter: (source) => options.withCommittedExampleScripts || !source.endsWith(".script.json"),
  });
  await cp(join(examplesDirectory, "upload-files"), join(projectDirectory, "upload-files"), {
    recursive: true,
  });
  await cp(join(examplesDirectory, "template.env.local"), join(projectDirectory, ".env.local"));
  const config = JSON.parse(
    await readFile(join(examplesDirectory, "markdown-e2e.config.json"), "utf8"),
  );
  config.apps.shop.environments.local.baseUrl = options.baseUrl;
  config.apps.shop.elementTimeoutMs = options.elementTimeoutMs ?? 5000;
  config.prerequisites = {
    "gift-wrap-switched-on": {
      check: fixtureShopSwitchCommand("gift-wrap", "is-on", options.switchesDirectory),
      fix: fixtureShopSwitchCommand("gift-wrap", "on", options.switchesDirectory),
    },
  };
  await writeFile(
    join(projectDirectory, "markdown-e2e.config.json"),
    JSON.stringify(config, null, 2),
  );

  const specPath = (specName: string) => join(projectDirectory, "specs/shop", `${specName}.md`);
  const scriptPath = (specName: string) => scriptPathForSpecPath(specPath(specName));
  return {
    projectDirectory,
    specPath,
    scriptPath,
    readScriptText: (specName) => readFile(scriptPath(specName), "utf8"),
    writeSpec: (specName, markdown) => writeFile(specPath(specName), markdown),
    async writeHandWrittenScript(specName, entries) {
      const spec = parseMarkdownSpec(await readFile(specPath(specName), "utf8"));
      const steps = spec.steps.map((step, index): SavedStepEntry => {
        const entry = entries[index];
        if (!entry) throw new Error(`Hand-written script has no entry for step ${step.number}`);
        return { stepHash: step.stepHash, stepText: step.text, ...entry };
      });
      await writeFile(
        scriptPath(specName),
        serializeScriptFile({ schemaVersion: SCRIPT_FILE_SCHEMA_VERSION, steps }),
      );
    },
  };
}
