import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "astro/zod";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";

const fileSegment = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const recordingTitle = z.string().trim().min(1);
const recordingIndex = z.array(z.object({ name: fileSegment, title: recordingTitle }));
const timeline = z
  .array(
    z.object({
      id: fileSegment,
      title: recordingTitle,
      expectation: z.string(),
      startSeconds: z.number().nonnegative(),
      endSeconds: z.number().positive(),
    }),
  )
  .min(1)
  .refine(
    (steps) =>
      steps.every(
        (step, i) =>
          step.endSeconds > step.startSeconds &&
          (i === 0 ? step.startSeconds === 0 : step.startSeconds > steps[i - 1].startSeconds),
      ),
    "Recording chapters must start at zero and advance in time",
  );

function readRecordingFile(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

export function readSessionRecordings(sessionId: string, read = readRecordingFile) {
  const directory = join(FLOW_SITE_CONTENT_DIRECTORY, "sessions", sessionId);
  const index = read(join(directory, "recording-index.json"));
  if (index === undefined) return [];

  return recordingIndex.parse(JSON.parse(index)).map(({ name, title }) => {
    const path = join(directory, "recordings", name, "chapters.json");
    const source = read(path);
    if (source === undefined) throw new Error(`Missing recording chapters: ${path}`);
    const base = `/sessions/${sessionId}/recordings/${name}`;
    const chapters = timeline.parse(JSON.parse(source)).map((step) => ({
      ...step,
      still: `${base}/step-pictures/${step.id}.jpg`,
    }));
    return {
      title,
      video: `${base}/flow.mp4`,
      chapters,
      duration: chapters[chapters.length - 1].endSeconds,
    };
  });
}

export type SessionRecording = ReturnType<typeof readSessionRecordings>[number];
