import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";

import { composeSavedFlowFrames, type SavedFlowCaption } from "./saved-flow-caption-track.ts";

const RUNNER_ROOT = resolve(import.meta.dirname, "..");

const runnerSource = join(RUNNER_ROOT, "packages/runner/src");
const requireFromRunner = createRequire(join(RUNNER_ROOT, "packages/runner/package.json"));
const { chromium } = requireFromRunner("playwright");
const { parseMarkdownSpec } = await import(join(RUNNER_ROOT, "packages/spec-format/src/index.ts"));
const { loadProjectSecrets } = await import(join(RUNNER_ROOT, "packages/credentials/src/index.ts"));
const { loadProjectConfig, resolveAppUnderTest } = await import(
  join(runnerSource, "project-config.ts")
);
const { readScriptFileIfPresent } = await import(join(runnerSource, "script-file-store.ts"));
const { performScriptAction, describeScriptAction } = await import(
  join(runnerSource, "script-action-replay.ts")
);
const { evaluateScriptCheck, describeScriptCheck } = await import(
  join(runnerSource, "script-check-replay.ts")
);
const { buildPlaywrightLocator } = await import(
  join(runnerSource, "playwright-element-locator.ts")
);
const { waitForSingleVisibleElement } = await import(join(runnerSource, "element-wait.ts"));

const VIEWPORT = { width: 1440, height: 900 };
const READING_PAUSE_MS = 1300;

const specPath = resolve(process.argv[2] ?? "");
if (!process.argv[3])
  throw new Error(
    "Usage: node tools/record-saved-flow-video.ts <spec.md> sessions/<session>/recordings",
  );
const outputDirectory = resolve(process.argv[3]);
const flowName = basename(specPath, ".md");
const { projectDirectory, config } = await loadProjectConfig(dirname(specPath));
const spec = parseMarkdownSpec(readFileSync(specPath, "utf8"));
const app = resolveAppUnderTest(config, spec.app, config.defaultEnvironment);
const secrets = await loadProjectSecrets({
  projectDirectory,
  secretNames: Object.keys(app.secretDescriptions),
  shellEnvironment: process.env,
});
const scriptFile = await readScriptFileIfPresent(specPath.replace(/\.md$/, ".script.json"));

const flowDirectory = join(outputDirectory, `${spec.app}-${flowName}`);
const recordingInProgressDirectory = `${flowDirectory}.recording-in-progress`;
rmSync(recordingInProgressDirectory, { recursive: true, force: true });
mkdirSync(join(recordingInProgressDirectory, "steps"), { recursive: true });
mkdirSync(join(recordingInProgressDirectory, "step-pictures"), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  baseURL: app.baseUrl,
  viewport: VIEWPORT,
  recordVideo: { dir: recordingInProgressDirectory, size: VIEWPORT },
});

await context.addInitScript(function installRecordingOverlay() {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", installRecordingOverlay, { once: true });
  }
  if (!document.documentElement || document.getElementById("recording-overlay-host")) return;
  {
    const host = document.createElement("div");
    host.id = "recording-overlay-host";
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML =
      '<div id="boxes"></div>' +
      '<div id="cursor" style="position:fixed;left:0;top:0;width:28px;height:28px;transform:translate(-100px,-100px)"><svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2l15 9-6.5 1.6L9 19z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>';
    document.documentElement.appendChild(host);
    const cursor = root.getElementById("cursor") as HTMLElement;
    const boxes = root.getElementById("boxes") as HTMLElement;
    document.addEventListener(
      "mousemove",
      (event) => {
        cursor.style.transform = `translate(${event.clientX - 4}px,${event.clientY - 2}px)`;
      },
      true,
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        const ripple = document.createElement("div");
        const colour = event.button === 2 ? "#dc2626" : "#f59e0b";
        ripple.style.cssText = `position:fixed;width:44px;height:44px;border-radius:50%;border:4px solid ${colour};left:${event.clientX - 22}px;top:${event.clientY - 22}px;transition:opacity .9s, transform .9s`;
        root.appendChild(ripple);
        requestAnimationFrame(() => {
          ripple.style.opacity = "0";
          ripple.style.transform = "scale(1.8)";
        });
        setTimeout(() => ripple.remove(), 1000);
      },
      true,
    );
    (window as unknown as Record<string, unknown>).recordingOverlay = {
      box(x: number, y: number, width: number, height: number, colour: string) {
        const box = document.createElement("div");
        box.style.cssText = `position:fixed;left:${x - 4}px;top:${y - 4}px;width:${width + 8}px;height:${height + 8}px;border:4px solid ${colour};border-radius:6px;box-sizing:border-box`;
        boxes.appendChild(box);
      },
      clearBoxes() {
        boxes.innerHTML = "";
      },
    };
  }
});

const page = await context.newPage();
const video = page.video();
if (!video) throw new Error("Saved flow recorder has no page video");
const videoStartedAtMs = performance.now();
const elapsedMs = () => Math.round(performance.now() - videoStartedAtMs);
const captions: SavedFlowCaption[] = [{ startMs: 0, text: "" }];
const stepStartSeconds: Record<number, number> = {};
type Overlay = {
  box(x: number, y: number, w: number, h: number, c: string): void;
  clearBoxes(): void;
};
const overlay = async (method: keyof Overlay, ...parameters: unknown[]) => {
  await page
    .evaluate(
      ([name, values]: readonly [keyof Overlay, unknown[]]) => {
        const target = (
          window as unknown as { recordingOverlay?: Record<string, (...v: unknown[]) => void> }
        ).recordingOverlay;
        target?.[name]?.(...values);
      },
      [method, parameters] as const,
    )
    .catch(() => undefined);
};
const boxAround = async (locator: unknown, colour: string) => {
  const element = buildPlaywrightLocator(page, locator);
  const box = await element
    .first()
    .boundingBox()
    .catch(() => null);
  if (box) await overlay("box", box.x, box.y, box.width, box.height, colour);
  return box;
};

const firstRecordedStep = spec.steps[0];
const firstSavedAction = scriptFile.steps.find(
  (entry: { stepHash: string }) => entry.stepHash === firstRecordedStep?.stepHash,
)?.actions[0];
if (firstSavedAction?.kind !== "navigate") {
  await page.goto(app.baseUrl, { timeout: app.elementTimeoutMs });
}
const actionContext = {
  page,
  projectDirectory,
  baseUrl: app.baseUrl,
  elementTimeoutMs: app.elementTimeoutMs,
  secrets,
};
let failed: string | undefined;

for (const step of spec.steps) {
  const saved = scriptFile.steps.find(
    (entry: { stepHash: string }) => entry.stepHash === step.stepHash,
  );
  if (!saved) {
    failed = `Step ${step.number} has no saved script entry; run the flow once without --no-llm first`;
    break;
  }
  const heading = `Step ${step.number} of ${spec.steps.length} · ${step.text}`;
  const startMs = elapsedMs();
  stepStartSeconds[step.number] = Math.round(startMs / 100) / 10;
  await overlay("clearBoxes");
  captions.push({ startMs, text: heading });
  await page.waitForTimeout(READING_PAUSE_MS);

  for (const action of saved.actions) {
    await overlay("clearBoxes");
    if (action.locator) {
      const waited = await waitForSingleVisibleElement(page, action.locator, app.elementTimeoutMs);
      if (waited.found) {
        await waited.element.scrollIntoViewIfNeeded().catch(() => undefined);
        const box = await boxAround(action.locator, "#f59e0b");
        if (box)
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
      }
    }
    captions.push({ startMs: elapsedMs(), text: `${heading}\n→ ${describeScriptAction(action)}` });
    await page.waitForTimeout(600);
    const outcome = await performScriptAction(actionContext, action);
    if (outcome.outcome !== "performed") {
      failed = `Step ${step.number}: ${describeScriptAction(action)} → ${outcome.outcome}`;
      break;
    }
    await page.waitForTimeout(350);
  }
  if (failed) break;

  await overlay("clearBoxes");
  const results: string[] = [];
  for (const check of saved.checks) {
    const outcome = await evaluateScriptCheck(page, check, app.elementTimeoutMs);
    const expectation = step.expectations[check.expectation - 1] ?? describeScriptCheck(check);
    if (!outcome.holds) {
      failed = `Step ${step.number}: expected ${expectation}, but ${outcome.observed}`;
      results.push(`✗ Expect: ${expectation}`);
      break;
    }
    if (check.locator) await boxAround(check.locator, "#16a34a");
    results.push(`✓ Expect: ${expectation}`);
  }
  const stepFileName = `step-${String(step.number).padStart(2, "0")}`;
  const stepCaption = `${heading}\n${results.join("\n")}`;
  captions.push({ startMs: elapsedMs(), text: stepCaption, stepFileName });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(recordingInProgressDirectory, `${stepFileName}.png`) });
  await page.waitForTimeout(READING_PAUSE_MS + 400);
  if (failed) break;
}

await context.close();
try {
  const composer = await browser.newPage({ viewport: VIEWPORT, offline: true });
  await composeSavedFlowFrames({
    composer,
    directory: recordingInProgressDirectory,
    rawVideoPath: await video.path(),
    captions,
  });
  await video.delete();
} finally {
  await browser.close();
}
const recordingResult = failed ? `FAILED: ${failed}` : `PASSED: ${spec.steps.length} steps`;
writeFileSync(join(recordingInProgressDirectory, "result.txt"), `${recordingResult}\n`);
writeFileSync(
  join(recordingInProgressDirectory, "step-start-seconds.json"),
  `${JSON.stringify(stepStartSeconds, null, 2)}\n`,
);
rmSync(flowDirectory, { recursive: true, force: true });
renameSync(recordingInProgressDirectory, flowDirectory);
console.log(recordingResult);
console.log(`Video: ${join(flowDirectory, "flow.mp4")}`);
process.exitCode = failed ? 1 : 0;
