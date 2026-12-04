import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "astro/zod";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./flow-site-content-directory.ts";

const moduleWorkflowSchema = z.object({
  id: z.string(),
  title: z.string(),
  apps: z.array(z.string()).min(1),
  stages: z.array(z.object({ label: z.string(), flow: z.string() })).min(1),
  signInFlowThatFirstStepOfOtherFlowsRepeats: z.string().optional(),
});

const flowSiteSettingsSchema = z.object({
  siteName: z.string().default("End-to-end flows"),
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
