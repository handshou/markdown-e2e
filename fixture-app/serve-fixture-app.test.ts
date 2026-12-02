import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningFixtureApp, startFixtureAppServer } from "./serve-fixture-app.ts";

let fixtureApp: RunningFixtureApp;

beforeAll(async () => {
  fixtureApp = await startFixtureAppServer({ port: 0 });
});

afterAll(async () => {
  await fixtureApp.stop();
});

describe("fixture app server", () => {
  it.each(["/", "/sign-in", "/products", "/products/blue-mug", "/basket", "/orders", "/account"])(
    "serves %s",
    async (route) => {
      const response = await fetch(`${fixtureApp.baseUrl}${route}`);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Corner Shop");
    },
  );

  it("answers 404 for a page that does not exist", async () => {
    expect((await fetch(`${fixtureApp.baseUrl}/nowhere`)).status).toBe(404);
  });
});
