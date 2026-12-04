import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { FLOW_SITE_CONTENT_DIRECTORY } from "../src/data/flow-site-content-directory.ts";

const siteDirectory = resolve(import.meta.dirname, "..");
const sessionsDirectory = join(FLOW_SITE_CONTENT_DIRECTORY, "sessions");
const publicSessionsDirectory = join(siteDirectory, "public/sessions");

const GIT_LFS_POINTER_START = "version https://git-lfs";

function isGitLfsPointerNotVideo(file: string): boolean {
  const start = Buffer.alloc(GIT_LFS_POINTER_START.length);
  const descriptor = openSync(file, "r");
  readSync(descriptor, start, 0, start.length, 0);
  closeSync(descriptor);
  return start.toString("utf8") === GIT_LFS_POINTER_START;
}

rmSync(publicSessionsDirectory, { recursive: true, force: true });

let copiedVideoCount = 0;
for (const sessionId of existsSync(sessionsDirectory) ? readdirSync(sessionsDirectory) : []) {
  const recordingsDirectory = join(sessionsDirectory, sessionId, "recordings");
  if (!existsSync(recordingsDirectory)) continue;
  for (const recordingName of readdirSync(recordingsDirectory)) {
    const target = join(publicSessionsDirectory, sessionId, "recordings", recordingName);
    const stepPictures = join(recordingsDirectory, recordingName, "step-pictures");
    if (existsSync(stepPictures)) {
      mkdirSync(target, { recursive: true });
      cpSync(stepPictures, join(target, "step-pictures"), { recursive: true });
    }
    const video = join(recordingsDirectory, recordingName, "flow.mp4");
    if (!existsSync(video)) continue;
    if (isGitLfsPointerNotVideo(video)) {
      throw new Error(
        `${video} is a Git LFS pointer, not a video. Run "git lfs pull", or enable Git LFS where the site is built.`,
      );
    }
    mkdirSync(target, { recursive: true });
    cpSync(video, join(target, "flow.mp4"));
    copiedVideoCount += 1;
  }
}
console.log(`Copied ${copiedVideoCount} session videos to ${publicSessionsDirectory}`);
