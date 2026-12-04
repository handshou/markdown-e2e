import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";
import { rewriteRepositoryLinksToSitePages } from "./src/markdown/rewrite-repository-links-to-site-pages.ts";

export default defineConfig({
  output: "static",
  trailingSlash: "always",
  redirects: { "/flows/": "/" },
  markdown: { processor: unified({ remarkPlugins: [rewriteRepositoryLinksToSitePages] }) },
});
