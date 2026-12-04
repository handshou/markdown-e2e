import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { imageMetadata } from "astro/assets/utils";
import { z } from "astro/zod";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";

export const FLOW_RESULT_STATUSES = [
  "passes",
  "passes-by-timing",
  "unstable",
  "blocked",
  "fails",
] as const;
export type FlowResultStatus = (typeof FLOW_RESULT_STATUSES)[number];

export const FLOW_RESULT_STATUS_LABELS: Record<FlowResultStatus, string> = {
  passes: "Passes",
  "passes-by-timing": "Passes by timing",
  unstable: "Unstable",
  blocked: "Blocked",
  fails: "Fails",
};

const sessionFlowResultSchema = z.object({
  app: z.string(),
  flow: z.string(),
  status: z.enum(FLOW_RESULT_STATUSES),
  replays: z.string(),
  note: z.string().optional(),
  findings: z.array(z.string()).default([]),
});

export type StepPicture = {
  path: string;
  largePicturePath: string | undefined;
  width: number;
  height: number;
};

export type SessionFlowResult = z.infer<typeof sessionFlowResultSchema> & {
  videoPath: string | undefined;
  stepPictures: Record<number, StepPicture>;
  stepStartSeconds: Record<number, number>;
  recordingResult: string | undefined;
  recordingStoppedEarly: boolean;
};

const STEP_PICTURE_FILE = /^step-(\d+)\.jpg$/;

async function readStepPictures(
  picturesDirectory: string,
  publicPicturesPath: string,
): Promise<Record<number, StepPicture>> {
  if (!existsSync(picturesDirectory)) return {};
  const stepPictures: Record<number, StepPicture> = {};
  for (const fileName of readdirSync(picturesDirectory)) {
    const stepNumber = STEP_PICTURE_FILE.exec(fileName)?.[1];
    if (!stepNumber) continue;
    const file = join(picturesDirectory, fileName);
    const { width, height } = await imageMetadata(readFileSync(file), file);
    const largePictureFileName = fileName.replace(/\.jpg$/, "-large.jpg");
    stepPictures[Number(stepNumber)] = {
      path: `${publicPicturesPath}/${fileName}`,
      largePicturePath: existsSync(join(picturesDirectory, largePictureFileName))
        ? `${publicPicturesPath}/${largePictureFileName}`
        : undefined,
      width,
      height,
    };
  }
  return stepPictures;
}

const stepStartSecondsSchema = z.record(z.string(), z.number());

function readStepStartSeconds(recordingDirectory: string): Record<number, number> {
  const stepStartSecondsFile = join(recordingDirectory, "step-start-seconds.json");
  if (!existsSync(stepStartSecondsFile)) return {};
  return stepStartSecondsSchema.parse(JSON.parse(readFileSync(stepStartSecondsFile, "utf8")));
}

export async function readSessionFlowResults(sessionId: string): Promise<SessionFlowResult[]> {
  const sessionDirectory = join(FLOW_SITE_CONTENT_DIRECTORY, "sessions", sessionId);
  const resultsFile = join(sessionDirectory, "flow-results.json");
  if (!existsSync(resultsFile)) return [];
  const results = z
    .array(sessionFlowResultSchema)
    .parse(JSON.parse(readFileSync(resultsFile, "utf8")));
  const readResultWithRecording = async (result: z.infer<typeof sessionFlowResultSchema>) => {
    const recordingDirectory = join(sessionDirectory, "recordings", `${result.app}-${result.flow}`);
    const recordingResultFile = join(recordingDirectory, "result.txt");
    const recordingResult = existsSync(recordingResultFile)
      ? readFileSync(recordingResultFile, "utf8").trim()
      : undefined;
    return {
      ...result,
      videoPath: existsSync(join(recordingDirectory, "flow.mp4"))
        ? `/sessions/${sessionId}/recordings/${result.app}-${result.flow}/flow.mp4`
        : undefined,
      stepPictures: await readStepPictures(
        join(recordingDirectory, "step-pictures"),
        `/sessions/${sessionId}/recordings/${result.app}-${result.flow}/step-pictures`,
      ),
      stepStartSeconds: readStepStartSeconds(recordingDirectory),
      recordingResult,
      recordingStoppedEarly: recordingResult?.startsWith("FAILED") ?? false,
    };
  };
  return Promise.all(results.map(readResultWithRecording));
}
