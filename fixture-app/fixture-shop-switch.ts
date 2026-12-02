import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_SHOP_SWITCH_NAMES = ["gift-wrap"] as const;
export type FixtureShopSwitchName = (typeof FIXTURE_SHOP_SWITCH_NAMES)[number];
export type FixtureShopSwitchCommandVerb = "on" | "off" | "is-on";

export const FIXTURE_SHOP_SWITCHES_DIRECTORY_VARIABLE = "FIXTURE_SHOP_SWITCHES_DIRECTORY";
export const EXIT_CODE_SWITCH_IS_OFF = 1;
export const EXIT_CODE_SWITCH_COMMAND_NOT_UNDERSTOOD = 2;

const fixtureShopSwitchScriptPath = fileURLToPath(import.meta.url);
const defaultFixtureShopSwitchesDirectory = join(dirname(fixtureShopSwitchScriptPath), ".switches");

const FIXTURE_SHOP_SWITCH_USAGE = `Usage: node fixture-shop-switch.ts <${FIXTURE_SHOP_SWITCH_NAMES.join("|")}> <on|off|is-on> [switches directory]`;

export function resolveFixtureShopSwitchesDirectory(switchesDirectory?: string): string {
  return (
    switchesDirectory ??
    process.env[FIXTURE_SHOP_SWITCHES_DIRECTORY_VARIABLE] ??
    defaultFixtureShopSwitchesDirectory
  );
}

export async function readFixtureShopSwitch(
  switchesDirectory: string,
  switchName: FixtureShopSwitchName,
): Promise<boolean> {
  try {
    return (await readFile(join(switchesDirectory, switchName), "utf8")).trim() === "on";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function writeFixtureShopSwitch(
  switchesDirectory: string,
  switchName: FixtureShopSwitchName,
  switchedOn: boolean,
): Promise<void> {
  await mkdir(switchesDirectory, { recursive: true });
  await writeFile(join(switchesDirectory, switchName), switchedOn ? "on\n" : "off\n");
}

export function fixtureShopSwitchCommand(
  switchName: FixtureShopSwitchName,
  verb: FixtureShopSwitchCommandVerb,
  switchesDirectory: string,
): string {
  return [process.execPath, fixtureShopSwitchScriptPath, switchName, verb, switchesDirectory]
    .map((argument) => JSON.stringify(argument))
    .join(" ");
}

function isFixtureShopSwitchName(value: string | undefined): value is FixtureShopSwitchName {
  return (FIXTURE_SHOP_SWITCH_NAMES as readonly string[]).includes(value ?? "");
}

async function runFixtureShopSwitchCommand(commandArguments: readonly string[]): Promise<number> {
  const [switchName, verb, switchesDirectoryArgument] = commandArguments;
  const switchesDirectory = resolveFixtureShopSwitchesDirectory(switchesDirectoryArgument);
  if (
    !isFixtureShopSwitchName(switchName) ||
    (verb !== "on" && verb !== "off" && verb !== "is-on")
  ) {
    console.error(FIXTURE_SHOP_SWITCH_USAGE);
    return EXIT_CODE_SWITCH_COMMAND_NOT_UNDERSTOOD;
  }
  if (verb === "is-on") {
    const switchedOn = await readFixtureShopSwitch(switchesDirectory, switchName);
    console.log(`Fixture shop switch ${switchName} is ${switchedOn ? "on" : "off"}`);
    return switchedOn ? 0 : EXIT_CODE_SWITCH_IS_OFF;
  }
  await writeFixtureShopSwitch(switchesDirectory, switchName, verb === "on");
  console.log(`Fixture shop switch ${switchName} is now ${verb}`);
  return 0;
}

if (process.argv[1] && fixtureShopSwitchScriptPath === process.argv[1]) {
  process.exitCode = await runFixtureShopSwitchCommand(process.argv.slice(2));
}
