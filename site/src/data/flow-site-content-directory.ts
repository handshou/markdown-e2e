import { resolve } from "node:path";

const EXAMPLE_CONTENT_DIRECTORY = "../examples";

export const FLOW_SITE_CONTENT_DIRECTORY = resolve(
  process.cwd(),
  process.env.FLOW_SITE_CONTENT_DIRECTORY ?? EXAMPLE_CONTENT_DIRECTORY,
);
