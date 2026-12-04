import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { imageMetadata } from "astro/assets/utils";
import {
  FLOW_SITE_HEADER_LOGO_FILE,
  FLOW_SITE_HEADER_LOGO_PUBLIC_DIRECTORY,
  FLOW_SITE_SETTINGS,
} from "./flow-site-settings.ts";

export type FlowSiteHeaderLogo = { path: string; alt: string; width: number; height: number };

export async function readFlowSiteHeaderLogo(): Promise<FlowSiteHeaderLogo | undefined> {
  if (!FLOW_SITE_HEADER_LOGO_FILE || !FLOW_SITE_SETTINGS.headerLogo) return undefined;
  const { width, height } = await imageMetadata(
    readFileSync(FLOW_SITE_HEADER_LOGO_FILE),
    FLOW_SITE_HEADER_LOGO_FILE,
  );
  return {
    path: `/${FLOW_SITE_HEADER_LOGO_PUBLIC_DIRECTORY}/${basename(FLOW_SITE_HEADER_LOGO_FILE)}`,
    alt: FLOW_SITE_SETTINGS.headerLogo.alt,
    width,
    height,
  };
}
