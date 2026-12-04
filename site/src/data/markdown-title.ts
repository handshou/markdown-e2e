export function readMarkdownTitle(body: string | undefined, fallbackTitle: string): string {
  return /^# (.+)$/m.exec(body ?? "")?.[1] ?? fallbackTitle;
}
