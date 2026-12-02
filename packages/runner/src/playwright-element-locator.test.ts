import type { ElementLocator } from "@markdown-e2e/spec-format";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildPlaywrightLocator } from "./playwright-element-locator.ts";

const PAGE_WITH_PUNCTUATION = `
  <p>Origins: 1 of 34 didn't match a jurisdiction</p>
  <p>say "hi" now</p>
  <p>a >> b</p>
  <p>Total: £8.00 (incl. tax) [final] 50%</p>
  <p>path/to_file-name.csv</p>
  <button>Don't save</button>
  <ul><li>Order 1042 isn't shipped</li><li>Order 1043 shipped</li></ul>
`;

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.setContent(PAGE_WITH_PUNCTUATION);
});

afterAll(async () => {
  await browser.close();
});

function countMatches(locator: ElementLocator): Promise<number> {
  return buildPlaywrightLocator(page, locator).count();
}

describe("buildPlaywrightLocator with punctuation in the text to match", () => {
  test.each([
    ["an apostrophe", "Origins: 1 of 34 didn't match a jurisdiction"],
    ["double quotes", 'say "hi" now'],
    ["the selector chaining token >>", "a >> b"],
    ["a currency sign, brackets and a percent sign", "Total: £8.00 (incl. tax) [final] 50%"],
    ["a slash, an underscore and a hyphen", "path/to_file-name.csv"],
  ])("finds text that contains %s", async (_description, text) => {
    expect(await countMatches({ text, textMatch: "contains" })).toBe(1);
  });

  test("finds a button whose name contains an apostrophe", async () => {
    expect(await countMatches({ role: "button", name: "Don't", nameMatch: "contains" })).toBe(1);
  });

  test("finds a list item by contained text with an apostrophe", async () => {
    expect(await countMatches({ role: "listitem", containing: ["1042", "isn't shipped"] })).toBe(1);
  });

  test("still matches whole words only", async () => {
    expect(await countMatches({ text: "Origins: 1 of 3", textMatch: "contains" })).toBe(0);
    expect(await countMatches({ text: "didn", textMatch: "contains" })).toBe(1);
  });

  test("treats a full stop as a literal character, not as any character", async () => {
    expect(await countMatches({ text: "£8x00", textMatch: "contains" })).toBe(0);
  });
});
