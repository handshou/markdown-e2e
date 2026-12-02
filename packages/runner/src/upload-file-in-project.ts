import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { describeProjectRelativeFilePathProblem } from "@markdown-e2e/spec-format";
import { EnvironmentError } from "./run-errors.ts";

export type UploadFileResolution =
  | { allowed: true; absolutePath: string }
  | { allowed: false; reason: string };

async function readRealFilePath(projectDirectory: string, file: string): Promise<string> {
  const expectedPath = join(projectDirectory, file);
  try {
    const realFilePath = await realpath(expectedPath);
    if ((await stat(realFilePath)).isFile()) return realFilePath;
  } catch (error) {
    throw new EnvironmentError(
      `Upload file not found: ${file} (looked for ${expectedPath}: ${(error as { code?: string }).code ?? (error as Error).message}). The path is relative to the project directory.`,
    );
  }
  throw new EnvironmentError(
    `Upload file not found: ${file} (${expectedPath} is not a file). The path is relative to the project directory.`,
  );
}

export async function resolveUploadFileInsideProject(
  projectDirectory: string,
  file: string,
): Promise<UploadFileResolution> {
  const pathProblem = describeProjectRelativeFilePathProblem(file);
  if (pathProblem) return { allowed: false, reason: `${file} was not uploaded: ${pathProblem}` };
  const realFilePath = await readRealFilePath(projectDirectory, file);
  const fromProject = relative(await realpath(projectDirectory), realFilePath);
  if (fromProject === ".." || fromProject.startsWith(`..${sep}`) || isAbsolute(fromProject)) {
    return {
      allowed: false,
      reason: `${file} was not uploaded: it is a link to a file outside the project directory`,
    };
  }
  return { allowed: true, absolutePath: realFilePath };
}
