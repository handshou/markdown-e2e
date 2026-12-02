import { readFile, rename, writeFile } from "node:fs/promises";
import {
  type ParsedSpec,
  parseScriptFileJson,
  type SavedStepEntry,
  SCRIPT_FILE_SCHEMA_VERSION,
  type ScriptFile,
  serializeScriptFile,
} from "@markdown-e2e/spec-format";

export async function readScriptFileIfPresent(scriptPath: string): Promise<ScriptFile> {
  let json: string;
  try {
    json = await readFile(scriptPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { schemaVersion: SCRIPT_FILE_SCHEMA_VERSION, steps: [] };
    }
    throw error;
  }
  return parseScriptFileJson(json, scriptPath);
}

export function replaceSavedStepEntry(
  scriptFile: ScriptFile,
  spec: ParsedSpec,
  entry: SavedStepEntry,
): ScriptFile {
  const entryByHash = new Map(scriptFile.steps.map((saved) => [saved.stepHash, saved]));
  entryByHash.set(entry.stepHash, entry);
  const steps = spec.steps.flatMap((step) => {
    const saved = entryByHash.get(step.stepHash);
    return saved ? [saved] : [];
  });
  return { schemaVersion: SCRIPT_FILE_SCHEMA_VERSION, steps };
}

export async function writeScriptFile(scriptPath: string, scriptFile: ScriptFile): Promise<void> {
  const temporaryPath = `${scriptPath}.tmp-${process.pid}`;
  await writeFile(temporaryPath, serializeScriptFile(scriptFile));
  await rename(temporaryPath, scriptPath);
}
