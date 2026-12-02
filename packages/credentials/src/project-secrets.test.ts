import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadProjectSecrets, SecretValueMissingError } from "./project-secrets.ts";

async function projectDirectoryWithEnvFile(envFileText: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "markdown-e2e-secrets-"));
  await writeFile(join(directory, ".env.local"), envFileText);
  return directory;
}

describe("loadProjectSecrets", () => {
  it("prefers a shell variable over .env.local", async () => {
    const projectDirectory = await projectDirectoryWithEnvFile(
      "EMAIL=file@example.test\nPASSWORD='from file'\n",
    );
    const secrets = await loadProjectSecrets({
      projectDirectory,
      secretNames: ["EMAIL", "PASSWORD"],
      shellEnvironment: { EMAIL: "shell@example.test" },
    });
    expect(secrets.readSecretValue("EMAIL")).toBe("shell@example.test");
    expect(secrets.readSecretValue("PASSWORD")).toBe("from file");
  });

  it("only reads the names the project declares", async () => {
    const projectDirectory = await projectDirectoryWithEnvFile("OTHER=x\n");
    const secrets = await loadProjectSecrets({
      projectDirectory,
      secretNames: ["EMAIL"],
      shellEnvironment: {},
    });
    expect(() => secrets.readSecretValue("OTHER")).toThrow(SecretValueMissingError);
    expect(() => secrets.readSecretValue("EMAIL")).toThrow(/Secret value missing for EMAIL/);
  });

  it("replaces secret values in page text with their names", async () => {
    const projectDirectory = await projectDirectoryWithEnvFile(
      "EMAIL=ada@example.test\nSHORT=ada\n",
    );
    const secrets = await loadProjectSecrets({
      projectDirectory,
      secretNames: ["EMAIL", "SHORT"],
      shellEnvironment: {},
    });
    expect(secrets.redactSecretValues("Signed in as ada@example.test")).toBe(
      "Signed in as [secret EMAIL]",
    );
  });
});
