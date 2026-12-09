/** "45 min" below an hour, "2h 15m" at or above — the two granularities course-level
 * time-on-task actually needs. Split out of src/lib/data/progress.ts (which imports Prisma)
 * so client components can use it without pulling the Prisma/pg module graph into the browser
 * bundle — a value import from a server-touching module drags the whole thing along, unlike a
 * type-only import of the same file, which erases at compile time. */
export function formatTimeSpent(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}
