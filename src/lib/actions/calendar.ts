'use server';

import { requireUser } from './guard';
import { getLearnerCalendarEvents, type CalendarEvent } from '@/lib/data/calendar';

/** Thin server-action wrapper so the Full Calendar grid can re-fetch a range-bound window as the
 * learner navigates months/weeks (CLAUDE.md's "no per-entity queries in a loop" / range-bound
 * query convention — the grid must not load-then-filter one giant window client-side). */
export async function getCalendarEventsForRange(from: Date, to: Date): Promise<CalendarEvent[]> {
  const user = await requireUser();
  return getLearnerCalendarEvents(user.id, from, to);
}
