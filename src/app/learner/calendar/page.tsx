import { getAuthUser } from '@/lib/supabase/server';
import { getLearnerCalendarEvents, type CalendarEvent } from '@/lib/data/calendar';
import { CalendarView } from './CalendarView';

// shortcut: initial window is -7d..+90d, wide enough for the default upcoming list and most
// calendar browsing without a round trip; navigating the grid further than that refetches via
// getCalendarEventsForRange (datesSet in CalendarView). Upgrade only if a real cohort needs a
// window wider than 90 days on first paint.
export default async function LearnerCalendarPage() {
  const user = await getAuthUser();
  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const to = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

  const events: CalendarEvent[] = user ? await getLearnerCalendarEvents(user.id, from, to) : [];

  return <CalendarView initialEvents={events} initialFrom={from} initialTo={to} />;
}
