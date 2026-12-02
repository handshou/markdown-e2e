import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { UsageOrConfigError } from "./project-config.ts";

async function collectMarkdownFilesUnder(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const found: string[] = [];
  for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await collectMarkdownFilesUnder(entryPath)));
    else if (entry.name.toLowerCase().endsWith(".md")) found.push(entryPath);
  }
  return found;
}

export async function collectSpecFilePaths(specArguments: readonly string[]): Promise<string[]> {
  const specPaths: string[] = [];
  for (const specArgument of specArguments) {
    const absolutePath = resolve(specArgument);
    const stats = await stat(absolutePath).catch(() => undefined);
    if (!stats) throw new UsageOrConfigError(`Spec path does not exist: ${specArgument}`);
    if (stats.isDirectory()) specPaths.push(...(await collectMarkdownFilesUnder(absolutePath)));
    else specPaths.push(absolutePath);
  }
  if (specPaths.length === 0) {
    throw new UsageOrConfigError(`No spec files found under: ${specArguments.join(", ")}`);
  }
  return [...new Set(specPaths)];
}
