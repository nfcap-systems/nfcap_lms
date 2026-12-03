import { getNotificationsForUser, getUnreadNotificationCount } from '@/lib/data/notifications';
import { LearnerNotificationsRealtimeBell } from './LearnerNotificationsRealtimeBell';

/** Server-only data boundary around LearnerNotificationsRealtimeBell, rendered under its own
 * `<Suspense>` in src/app/learner/layout.tsx (same pattern as WioaNavLink) so the per-user
 * notifications query doesn't drag the rest of the shell into the same dynamic/postponed boundary
 * (CLAUDE.md performance convention #1 — cacheComponents stays a cached shell with per-user
 * dynamic holes, never `export const dynamic = 'force-dynamic'`).
 *
 * Real-time rollout, final slice of the Event Ownership Matrix
 * (`docs/plans/realtime-sync-architecture-kickoff.md`) — this used to render the plain
 * `LearnerNotificationsBell` directly; the real-time wrapper now owns that, seeded from this same
 * server-fetched data. */
export async function ResolvedLearnerNotifications({ userId }: { userId: string }) {
  const [notifications, unreadCount] = await Promise.all([
    getNotificationsForUser(userId),
    getUnreadNotificationCount(userId),
  ]);
  return (
    <LearnerNotificationsRealtimeBell
      userId={userId}
      initialNotifications={notifications}
      initialUnreadCount={unreadCount}
    />
  );
}
