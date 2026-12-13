import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type SavedFlowCaption = {
  startMs: number;
  text: string;
  stepFileName?: string;
};

type CaptionComposer = {
  setContent(html: string): Promise<void>;
  evaluate<T, A>(render: (input: A) => T, input: A): Promise<T>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  screenshot(options: { path: string }): Promise<Buffer>;
};

const COMPRESSED_VIDEO_ENCODING = [
  "-c:v",
  "libx264",
  "-crf",
  "32",
  "-preset",
  "veryslow",
  "-r",
  "10",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  "-an",
];

function writeStepPictures(directory: string, step: string, footer: string) {
  const screenshot = join(directory, `${step}.png`);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    screenshot,
    "-i",
    footer,
    "-filter_complex",
    "vstack=inputs=2,split=3[full][small][large];[small]scale=640:-1[thumbnail];[large]scale=1280:-1[preview]",
    "-map",
    "[full]",
    join(directory, "steps", `${step}.png`),
    "-map",
    "[thumbnail]",
    "-q:v",
    "5",
    join(directory, "step-pictures", `${step}.jpg`),
    "-map",
    "[preview]",
    "-q:v",
    "4",
    join(directory, "step-pictures", `${step}-large.jpg`),
  ]);
  rmSync(screenshot);
}

export async function composeSavedFlowFrames({
  composer,
  directory,
  rawVideoPath,
  captions,
}: {
  composer: CaptionComposer;
  directory: string;
  rawVideoPath: string;
  captions: SavedFlowCaption[];
}) {
  const track = join(directory, "caption-track");
  mkdirSync(track);
  await composer.setContent(
    '<!doctype html><body style="margin:0;background:#111827;color:white;box-sizing:border-box;min-height:128px;border-top:4px solid #f59e0b;padding:14px 20px;font:600 24px/32px system-ui;white-space:pre-wrap;overflow-wrap:anywhere"></body>',
  );
  const size = await composer.evaluate(
    (texts) => {
      let height = 0;
      for (const text of texts) {
        document.body.textContent = text;
        height = Math.max(height, document.body.offsetHeight);
      }
      return { width: window.innerWidth, height: Math.ceil(height / 2) * 2 };
    },
    captions.map((caption) => caption.text),
  );
  await composer.setViewportSize(size);

  const playlist: string[] = [];
  for (const [index, caption] of captions.entries()) {
    const file = `caption-${index}.png`;
    const path = join(track, file);
    await composer.evaluate((text) => {
      document.body.textContent = text;
      const root = document.documentElement;
      if (root.scrollHeight > window.innerHeight || root.scrollWidth > window.innerWidth) {
        throw new Error("Saved flow caption exceeds the measured footer");
      }
    }, caption.text);
    await composer.screenshot({ path });
    if (caption.stepFileName) writeStepPictures(directory, caption.stepFileName, path);
    playlist.push(`file ${file}`);
    const next = captions[index + 1];
    if (next) playlist.push(`duration ${(next.startMs - caption.startMs) / 1000}`);
  }
  const manifest = join(track, "captions.ffconcat");
  writeFileSync(manifest, `${playlist.join("\n")}\n`);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    rawVideoPath,
    "-f",
    "concat",
    "-i",
    manifest,
    "-filter_complex",
    "[1:v]format=yuv420p,tpad=stop_mode=clone:stop=-1[footer];[0:v][footer]vstack=inputs=2:shortest=1",
    ...COMPRESSED_VIDEO_ENCODING,
    join(directory, "flow.mp4"),
  ]);
  rmSync(track, { recursive: true });
}
