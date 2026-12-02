import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const PROJECT_ENV_FILE_NAME = ".env.local";

export class SecretValueMissingError extends Error {
  constructor(secretName: string) {
    super(
      `Secret value missing for ${secretName}: set it in the shell or in ${PROJECT_ENV_FILE_NAME} in the project directory`,
    );
    this.name = "SecretValueMissingError";
  }
}

export type ProjectSecrets = {
  secretNames: readonly string[];
  readSecretValue: (secretName: string) => string;
  redactSecretValues: (text: string) => string;
};

export function parseEnvFileText(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const name = line
      .slice(0, separator)
      .replace(/^export\s+/, "")
      .trim();
    const rawValue = line.slice(separator + 1).trim();
    const quoted = /^(["'])(.*)\1$/.exec(rawValue);
    values.set(name, quoted ? (quoted[2] ?? "") : rawValue);
  }
  return values;
}

async function readProjectEnvFile(projectDirectory: string): Promise<Map<string, string>> {
  try {
    return parseEnvFileText(await readFile(join(projectDirectory, PROJECT_ENV_FILE_NAME), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map();
    throw error;
  }
}

export async function loadProjectSecrets(options: {
  projectDirectory: string;
  secretNames: readonly string[];
  shellEnvironment: Readonly<Record<string, string | undefined>>;
}): Promise<ProjectSecrets> {
  const envFileValues = await readProjectEnvFile(options.projectDirectory);
  const valueByName = new Map<string, string>();
  for (const secretName of options.secretNames) {
    const value = options.shellEnvironment[secretName] ?? envFileValues.get(secretName);
    if (value !== undefined && value !== "") valueByName.set(secretName, value);
  }
  const longestFirst = [...valueByName].toSorted(([, a], [, b]) => b.length - a.length);

  return {
    secretNames: options.secretNames,
    readSecretValue(secretName) {
      const value = valueByName.get(secretName);
      if (value === undefined) throw new SecretValueMissingError(secretName);
      return value;
    },
    redactSecretValues(text) {
      let redacted = text;
      for (const [secretName, value] of longestFirst) {
        redacted = redacted.replaceAll(value, `[secret ${secretName}]`);
      }
      return redacted;
    },
  };
}
