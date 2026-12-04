const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatSessionDate(date: Date): string {
  return dateFormat.format(date);
}

export function formatSessionDateRange(startDate: Date, endDate: Date | undefined): string {
  if (!endDate) return `${formatSessionDate(startDate)} to now (open)`;
  if (endDate.getTime() === startDate.getTime()) return formatSessionDate(startDate);
  return `${formatSessionDate(startDate)} to ${formatSessionDate(endDate)}`;
}
