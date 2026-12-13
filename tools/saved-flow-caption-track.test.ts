import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { composeSavedFlowFrames } from "./saved-flow-caption-track.ts";

const requireFromRunner = createRequire(
  new URL("../packages/runner/package.json", import.meta.url),
);
const { chromium } = requireFromRunner("playwright");
const viewport = { width: 1440, height: 900 };

function inspectFrame(path: string, width: number, seconds = 0) {
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      ...(seconds ? ["-ss", String(seconds)] : []),
      "-i",
      path,
      "-frames:v",
      "1",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "pipe:1",
    ],
    { maxBuffer: 8_000_000 },
  );
  const scale = width / viewport.width;
  const appHeight = viewport.height * scale;
  const height = pixels.length / width;
  assert.ok(Number.isInteger(height) && height > appHeight, `${path}: ${width} × ${height}`);
  const row = (y: number) => pixels.subarray(y * width, (y + 1) * width);
  assert.ok(row(0).every((pixel) => pixel > 215));
  assert.ok(row(appHeight / 2).every((pixel) => pixel < 30));
  assert.ok(row(appHeight - 1).every((pixel) => pixel > 215));
  assert.ok(row(appHeight + Math.round(10 * scale)).every((pixel) => pixel < 70));
  assert.ok(row(height - 1).every((pixel) => pixel < 70));
  const lines: number[] = [];
  for (let y = appHeight + Math.round(16 * scale); y < height; y++) {
    if (!row(y).some((pixel) => pixel > 150)) continue;
    const line = Math.floor(((y - appHeight) / scale - 18) / 32);
    if (!lines.includes(line)) lines.push(line);
  }
  return { height, lines: lines.length };
}

test("saved flow video and all step images preserve the bottom edge above one fixed, wrapped caption area", async () => {
  const directory = mkdtempSync(join(tmpdir(), "saved-flow-caption-track-"));
  const browser = await chromium.launch({ headless: true });
  try {
    mkdirSync(join(directory, "steps"));
    mkdirSync(join(directory, "step-pictures"));
    const context = await browser.newContext({
      viewport,
      offline: true,
      recordVideo: { dir: directory, size: viewport },
    });
    const page = await context.newPage();
    const video = page.video();
    await page.setContent(
      '<body style="margin:0;background:linear-gradient(white 5%,black 5% 95%,white 95%)">',
    );
    await page.screenshot({ path: join(directory, "step-01.png") });
    await page.screenshot({ path: join(directory, "step-02.png") });
    await page.waitForTimeout(1800);
    await context.close();
    const composer = await browser.newPage({ viewport, offline: true });
    const checks = Array.from({ length: 28 }, (_, index) => `✓ Expect: line ${index + 1}`);
    await composeSavedFlowFrames({
      composer,
      directory,
      rawVideoPath: await video.path(),
      captions: [
        { startMs: 0, text: "" },
        { startMs: 250, text: "First step", stepFileName: "step-01" },
        {
          startMs: 800,
          text: ["Second step", "W".repeat(160), ...checks, "✗ Expect: last check"].join("\n"),
          stepFileName: "step-02",
        },
      ],
    });
    const mp4 = join(directory, "flow.mp4");
    const first = inspectFrame(mp4, viewport.width, 0.5);
    const final = inspectFrame(mp4, viewport.width, 1.6);
    assert.equal(inspectFrame(mp4, viewport.width, 0.1).lines, 0);
    assert.equal(first.lines, 1);
    assert.equal(first.height, final.height);
    assert.ok(final.lines >= checks.length + 5);
    assert.equal(final.height, viewport.height + 32 + final.lines * 32);
    for (const [step, expected] of [
      ["step-01", first],
      ["step-02", final],
    ] as const) {
      assert.deepEqual(inspectFrame(join(directory, "steps", `${step}.png`), 1440), expected);
      for (const [width, suffix] of [
        [640, ""],
        [1280, "-large"],
      ] as const) {
        const image = inspectFrame(join(directory, "step-pictures", `${step}${suffix}.jpg`), width);
        assert.equal(image.lines, expected.lines);
        assert.ok(Math.abs(image.height - (expected.height * width) / 1440) <= 1);
      }
    }
  } finally {
    await browser.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
