import { describe, expect, it } from "vitest";
import {
  parseScriptFileJson,
  type ScriptFile,
  ScriptFileInvalidError,
  scriptPathForSpecPath,
  serializeScriptFile,
} from "./script-file-schema.ts";
import type { StepHash } from "./step-hash.ts";

const scriptFile: ScriptFile = {
  schemaVersion: 1,
  steps: [
    {
      stepHash: "0123456789abcdef" as StepHash,
      stepText: 'Click "Add to basket".',
      actions: [{ kind: "click", locator: { role: "button", name: "Add to basket" } }],
      checks: [
        {
          kind: "visible",
          expectation: 1,
          locator: {
            role: "row",
            containing: ["Blue mug", "£8.00"],
            within: { role: "table", name: "Basket" },
          },
        },
      ],
    },
  ],
};

function scriptJsonWithLocator(locator: unknown): string {
  return JSON.stringify({
    schemaVersion: 1,
    steps: [{ ...scriptFile.steps[0], actions: [{ kind: "click", locator }] }],
  });
}

function scriptJsonWithAction(action: unknown): string {
  return JSON.stringify({
    schemaVersion: 1,
    steps: [{ ...scriptFile.steps[0], actions: [action] }],
  });
}

describe("script file schema", () => {
  it("round-trips through its own serialisation byte for byte", () => {
    const serialized = serializeScriptFile(scriptFile);
    expect(serializeScriptFile(parseScriptFileJson(serialized, "x.script.json"))).toBe(serialized);
  });

  it("accepts a hand-formatted file", () => {
    const compact = JSON.stringify(scriptFile);
    expect(parseScriptFileJson(compact, "x.script.json")).toEqual(scriptFile);
  });

  it("rejects CSS and XPath style locators and other unknown fields", () => {
    expect(() =>
      parseScriptFileJson(scriptJsonWithLocator({ css: "#add" }), "x.script.json"),
    ).toThrow(ScriptFileInvalidError);
  });

  it("rejects a locator with no anchor or with two", () => {
    expect(() => parseScriptFileJson(scriptJsonWithLocator({ name: "Add" }), "x")).toThrow(
      /exactly one/,
    );
    expect(() =>
      parseScriptFileJson(scriptJsonWithLocator({ role: "button", text: "Add" }), "x"),
    ).toThrow(/exactly one/);
  });

  it("rejects navigation that leaves the app under test", () => {
    const offSite = JSON.stringify({
      schemaVersion: 1,
      steps: [
        { ...scriptFile.steps[0], actions: [{ kind: "navigate", path: "//elsewhere.example/" }] },
      ],
    });
    expect(() => parseScriptFileJson(offSite, "x")).toThrow(/stay on the app/);
  });

  it("rejects a fill that has both a literal value and a secret", () => {
    const both = JSON.stringify({
      schemaVersion: 1,
      steps: [
        {
          ...scriptFile.steps[0],
          actions: [
            { kind: "fill", locator: { role: "textbox", name: "Email" }, value: "a", secret: "B" },
          ],
        },
      ],
    });
    expect(() => parseScriptFileJson(both, "x")).toThrow(/exactly one of value or secret/);
  });

  it("accepts an upload of a file named by a path inside the project", () => {
    const upload = scriptJsonWithAction({
      kind: "upload",
      locator: { role: "button", name: "Orders file" },
      file: "upload-files/orders.csv",
    });
    expect(parseScriptFileJson(upload, "x").steps[0]?.actions).toEqual([
      {
        kind: "upload",
        locator: { role: "button", name: "Orders file" },
        file: "upload-files/orders.csv",
      },
    ]);
  });

  it.each([
    ["../outside.csv", /without \.\./],
    ["upload-files/../../outside.csv", /without \.\./],
    ["upload-files\\..\\..\\outside.csv", /without \.\./],
    ["/etc/hosts", /not absolute/],
    ["~/orders.csv", /not absolute/],
    ["C:\\orders.csv", /not absolute/],
    ["", /Too small/],
  ])("rejects an upload of the file path %j", (file, problem) => {
    const upload = scriptJsonWithAction({
      kind: "upload",
      locator: { role: "button", name: "Orders file" },
      file,
    });
    expect(() => parseScriptFileJson(upload, "x")).toThrow(problem);
  });

  it("rejects an upload with no file, no element, or a field it does not know", () => {
    const locator = { role: "button", name: "Orders file" };
    for (const action of [
      { kind: "upload", locator },
      { kind: "upload", file: "orders.csv" },
      { kind: "upload", locator, file: "orders.csv", contents: "a,b" },
    ]) {
      expect(() => parseScriptFileJson(scriptJsonWithAction(action), "x")).toThrow(
        ScriptFileInvalidError,
      );
    }
  });

  it.each(["disabled", "enabled"])("accepts a %s check with a locator", (kind) => {
    const check = { kind, expectation: 1, locator: { role: "button", name: "Place order" } };
    const json = JSON.stringify({
      schemaVersion: 1,
      steps: [{ ...scriptFile.steps[0], checks: [check] }],
    });
    expect(parseScriptFileJson(json, "x").steps[0]?.checks).toEqual([check]);
  });

  it.each(["disabled", "enabled"])(
    "rejects a %s check with no locator or with a field it does not know",
    (kind) => {
      const locator = { role: "button", name: "Place order" };
      for (const check of [
        { kind, expectation: 1 },
        { kind, expectation: 1, locator, value: "true" },
        { kind, locator },
      ]) {
        const json = JSON.stringify({
          schemaVersion: 1,
          steps: [{ ...scriptFile.steps[0], checks: [check] }],
        });
        expect(() => parseScriptFileJson(json, "x")).toThrow(ScriptFileInvalidError);
      }
    },
  );

  it("puts the script file beside the spec", () => {
    expect(scriptPathForSpecPath("specs/shop/add-to-basket.md")).toBe(
      "specs/shop/add-to-basket.script.json",
    );
  });
});
