import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "astro/zod";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";

const workflowJourneyLinkSchema = z.object({ label: z.string(), href: z.string() });

const moduleWorkflowSchema = z.object({
  id: z.string(),
  title: z.string(),
  apps: z.array(z.string()).min(1),
  stages: z.array(z.object({ label: z.string(), flow: z.string() })).min(1),
  signInFlowThatFirstStepOfOtherFlowsRepeats: z.string().optional(),
  journey: z
    .object({
      steps: z.array(workflowJourneyLinkSchema).min(1),
      branches: z.array(workflowJourneyLinkSchema.extend({ description: z.string() })),
      note: z.string().optional(),
    })
    .optional(),
});

const flowSiteSettingsSchema = z.object({
  siteName: z.string().default("End-to-end flows"),
  headerLogo: z.object({ file: z.string(), alt: z.string() }).optional(),
  headerLinks: z.array(z.object({ label: z.string(), href: z.string() })).default([]),
  workflows: z.array(moduleWorkflowSchema).default([]),
});

export type ModuleWorkflow = z.infer<typeof moduleWorkflowSchema>;
export type ModuleWorkflowStage = ModuleWorkflow["stages"][number];

const FLOW_SITE_SETTINGS_FILE = join(FLOW_SITE_CONTENT_DIRECTORY, "flow-site.json");

export const FLOW_SITE_SETTINGS = flowSiteSettingsSchema.parse(
  existsSync(FLOW_SITE_SETTINGS_FILE)
    ? JSON.parse(readFileSync(FLOW_SITE_SETTINGS_FILE, "utf8"))
    : {},
);

export const FLOW_SITE_HEADER_LOGO_FILE = FLOW_SITE_SETTINGS.headerLogo
  ? join(FLOW_SITE_CONTENT_DIRECTORY, FLOW_SITE_SETTINGS.headerLogo.file)
  : undefined;

export const FLOW_SITE_HEADER_LOGO_PUBLIC_DIRECTORY = "flow-site";
