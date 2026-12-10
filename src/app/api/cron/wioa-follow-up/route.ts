import { NextResponse, type NextRequest } from 'next/server';
import {
  runWioaFollowUpNotificationSweep,
  runSessionReminderSweep,
} from '@/lib/actions/wioa-notifications';
import { runWeeklyHoursStatusSweep } from '@/lib/actions/weekly-hours-status';

/** NOTIF-3. Same shape as `src/app/api/cron/data-retention/route.ts`: triggered on a schedule, not
 * by any user, so this relies on `CRON_SECRET` rather than a Supabase session. Also runs the
 * Learner Calendar's session/appointment reminder sweep (docs/plans/learner-calendar-kickoff.md)
 * and the weekly hours status sweep (docs/superpowers/plans/2026-12-10-weekly-hours-tracking.md)
 * — same daily cadence, so both ride this existing route rather than a second/third cron. */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!secret || provided !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [wioaFollowUp, sessionReminders, weeklyHoursStatus] = await Promise.all([
    runWioaFollowUpNotificationSweep(),
    runSessionReminderSweep(),
    runWeeklyHoursStatusSweep(),
  ]);
  return NextResponse.json({ wioaFollowUp, sessionReminders, weeklyHoursStatus });
}
