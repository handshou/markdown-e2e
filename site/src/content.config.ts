import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { join } from "node:path";
import { FLOW_SITE_CONTENT_DIRECTORY } from "./data/flow-site-content-directory.ts";

const sessionsDirectory = join(FLOW_SITE_CONTENT_DIRECTORY, "sessions");

const entryIdWithoutExtension = ({ entry }: { entry: string }) => entry.replace(/\.md$/, "");

const sessions = defineCollection({
  loader: glob({
    base: sessionsDirectory,
    pattern: "*/session.md",
    generateId: ({ entry }) => entry.split("/")[0] ?? entry,
  }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    startDate: z.coerce.date(),
    endDate: z.coerce.date().optional(),
    environment: z.string(),
    appBranch: z.string().optional(),
    appPullRequest: z.string().optional(),
    appTickets: z.array(z.string()).default([]),
    appCommit: z.string().optional(),
    flowsCommit: z.string().optional(),
    runnerCommit: z.string().optional(),
  }),
});

const findings = defineCollection({
  loader: glob({
    base: sessionsDirectory,
    pattern: "*/findings/*.md",
    generateId: entryIdWithoutExtension,
  }),
  schema: z.object({
    status: z.enum(["open", "intended", "fixed"]),
    summary: z.string(),
    effectOnFlows: z.string(),
  }),
});

const notes = defineCollection({
  loader: glob({
    base: sessionsDirectory,
    pattern: "*/notes/*.md",
    generateId: entryIdWithoutExtension,
  }),
  schema: z.object({ summary: z.string() }),
});

const flows = defineCollection({
  loader: glob({
    base: join(FLOW_SITE_CONTENT_DIRECTORY, "specs"),
    pattern: "*/*.md",
    generateId: entryIdWithoutExtension,
  }),
  schema: z.object({ app: z.string() }),
});

export const collections = { sessions, findings, notes, flows };
