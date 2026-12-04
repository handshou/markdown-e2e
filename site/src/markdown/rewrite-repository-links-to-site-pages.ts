type MarkdownNode = { type: string; url?: string; children?: MarkdownNode[] };

const SESSION_DOCUMENT_LINK = /(?:^|\/)sessions\/([^/]+)\/(findings|notes)\/([^/]+)\.md$/;

function rewriteLinksIn(node: MarkdownNode): void {
  if (node.type === "link" && node.url) {
    const match = SESSION_DOCUMENT_LINK.exec(node.url);
    if (match) node.url = `/sessions/${match[1]}/${match[2]}/${match[3]}/`;
  }
  for (const child of node.children ?? []) rewriteLinksIn(child);
}

export function rewriteRepositoryLinksToSitePages() {
  return (tree: MarkdownNode) => rewriteLinksIn(tree);
}
