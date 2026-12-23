/**
 * Format a duration between two ISO timestamps as "Xh Ym".
 * @param startIso - Start timestamp (ISO string)
 * @param finishIso - Finish timestamp (ISO string)
 * @returns Formatted duration string like "6h 30m", or "0m" if invalid/negative
 */
export function formatDuration(startIso: string, finishIso: string): string {
  const start = new Date(startIso).getTime();
  const finish = new Date(finishIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(finish) || finish < start) {
    return "0m";
  }
  const totalMinutes = Math.floor((finish - start) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}
