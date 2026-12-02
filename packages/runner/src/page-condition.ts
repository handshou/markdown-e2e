import type { Page, Request } from "playwright";

export type PageCondition = "settled" | "still-changing";

export const PAGE_CONDITION_SAMPLE_GAP_MS = 500;
const DOM_QUIET_PERIOD_MS = 300;

const inFlightRequestsByPage = new WeakMap<Page, Set<Request>>();

export function trackInFlightRequests(page: Page): void {
  const inFlight = new Set<Request>();
  inFlightRequestsByPage.set(page, inFlight);
  page.on("request", (request) => inFlight.add(request));
  page.on("requestfinished", (request) => inFlight.delete(request));
  page.on("requestfailed", (request) => inFlight.delete(request));
}

type PageSample = { fingerprint: string; loaded: boolean; busy: boolean };

async function samplePage(page: Page): Promise<PageSample> {
  return page
    .evaluate(() => ({
      fingerprint: `${location.href}|${document.body?.outerHTML ?? ""}`,
      loaded: document.readyState === "complete",
      busy: document.querySelector('[aria-busy="true"], [role="progressbar"]') !== null,
    }))
    .catch(() => ({ fingerprint: `unreadable-${Date.now()}`, loaded: false, busy: true }));
}

export async function observePageCondition(page: Page): Promise<PageCondition> {
  const before = await samplePage(page);
  await page.waitForTimeout(PAGE_CONDITION_SAMPLE_GAP_MS);
  const after = await samplePage(page);
  const requestsInFlight = (inFlightRequestsByPage.get(page)?.size ?? 0) > 0;
  const quiet =
    before.fingerprint === after.fingerprint && after.loaded && !after.busy && !requestsInFlight;
  return quiet ? "settled" : "still-changing";
}

export async function waitForPageToSettle(page: Page, maximumWaitMs: number): Promise<void> {
  const deadline = Date.now() + maximumWaitMs;
  await page.waitForLoadState("load", { timeout: maximumWaitMs }).catch(() => undefined);
  let previous = await samplePage(page);
  while (Date.now() < deadline) {
    await page.waitForTimeout(DOM_QUIET_PERIOD_MS);
    const current = await samplePage(page);
    const requestsInFlight = (inFlightRequestsByPage.get(page)?.size ?? 0) > 0;
    if (
      current.fingerprint === previous.fingerprint &&
      current.loaded &&
      !current.busy &&
      !requestsInFlight
    ) {
      return;
    }
    previous = current;
  }
}
