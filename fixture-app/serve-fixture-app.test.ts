import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFixtureShopSwitch } from "./fixture-shop-switch.ts";
import {
  type RunningFixtureApp,
  startFixtureAppServerWithOwnSwitches,
} from "./serve-fixture-app.ts";

let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  fixtureApp = await startFixtureAppServerWithOwnSwitches();
});

afterAll(async () => {
  await fixtureApp.stop();
});

describe("fixture app server", () => {
  it.each([
    "/",
    "/sign-in",
    "/products",
    "/products/blue-mug",
    "/basket",
    "/orders",
    "/import-orders",
    "/account",
  ])("serves %s", async (route) => {
    const response = await fetch(`${fixtureApp.baseUrl}${route}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Corner Shop");
  });

  it("answers 404 for a page that does not exist", async () => {
    expect((await fetch(`${fixtureApp.baseUrl}/nowhere`)).status).toBe(404);
  });

  it("reports a switch as off until its file says on, without a restart", async () => {
    const readSwitches = async () => (await fetch(`${fixtureApp.baseUrl}/switches.json`)).json();
    expect(await readSwitches()).toEqual({ "gift-wrap": false });
    await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", true);
    expect(await readSwitches()).toEqual({ "gift-wrap": true });
    await writeFixtureShopSwitch(fixtureApp.switchesDirectory, "gift-wrap", false);
    expect(await readSwitches()).toEqual({ "gift-wrap": false });
  });
});
