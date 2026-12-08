export type SessionAppLink = { label: string; href: string };

const GITHUB_PULL_REQUEST_URL = /github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/;
const LINEAR_ISSUE_URL = /linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/;

export function labelSessionAppLink(href: string): string {
  const pullRequestNumber = GITHUB_PULL_REQUEST_URL.exec(href)?.[1];
  if (pullRequestNumber) return `PR #${pullRequestNumber}`;
  const linearIssueId = LINEAR_ISSUE_URL.exec(href)?.[1];
  if (linearIssueId) return linearIssueId.toUpperCase();
  return href;
}

export function listSessionAppLinks(sessionData: {
  appPullRequest?: string | undefined;
  appTickets: string[];
}): SessionAppLink[] {
  const hrefs = sessionData.appPullRequest
    ? [sessionData.appPullRequest, ...sessionData.appTickets]
    : sessionData.appTickets;
  return hrefs.map((href) => ({ label: labelSessionAppLink(href), href }));
}
