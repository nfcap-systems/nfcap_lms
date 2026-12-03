import { getAuthUser } from '@/lib/supabase/server';
import { getNotificationsForUser, getUnreadNotificationCount } from '@/lib/data/notifications';
import { StaffNotificationsBell } from './StaffNotificationsBell';
import { StaffNotificationsRealtimeBell } from './StaffNotificationsRealtimeBell';

/** Server-only data boundary around the notifications bell, rendered under ONE shared
 * `<Suspense>` in each staff layout (/admin, /coordinator, /partner).
 *
 * Found 2026-11-30 diagnosing a pre-existing, already-documented bug (`docs/build/
 * DEFECTS_AND_HARDENING.md` D-1 — "resumable slots" `cacheComponents` mismatch) that fires on
 * every dynamic `[param]` route under any of these three layouts, confirmed via a stripped-down
 * page rendering nothing but its own route param — meaning the two separate Suspense boundaries
 * these layouts previously had, nested alongside a third dynamic hole from the page itself, is
 * more dynamic-hole nesting than Next 16.3.4's PPR resume mechanism can reliably reassemble. A
 * page-level `export const instant = false` opt-out was tried and confirmed NOT to fix it (the
 * bug is in the layout, not the page). Collapsing these two layout-level holes into one was the
 * scoped fix for that — this component originally also rendered `HeaderAccountMenu` alongside the
 * bell.
 *
 * Removed 2026-12-01: that account menu (avatar/name/email, Account, Log out) was an exact
 * duplicate of the sidebar footer's own `NavUser`/`ResolvedNavUser` menu — two redundant,
 * identically-functioned account menus on the same screen. The sidebar one stays; this component
 * now only resolves the notifications bell.
 *
 * Real-time rollout, final slice of the Event Ownership Matrix
 * (`docs/plans/realtime-sync-architecture-kickoff.md`) — renders the real-time wrapper once a
 * user is resolved; falls back to the plain, non-live bell in the no-user edge case (session
 * expired mid-render) rather than mounting a real-time subscription with no user to scope it to. */
export async function ResolvedStaffHeaderMenus() {
  const user = await getAuthUser();
  if (!user) return <StaffNotificationsBell notifications={[]} unreadCount={0} />;

  const [notifications, unreadCount] = await Promise.all([
    getNotificationsForUser(user.id),
    getUnreadNotificationCount(user.id),
  ]);

  return (
    <StaffNotificationsRealtimeBell
      userId={user.id}
      initialNotifications={notifications}
      initialUnreadCount={unreadCount}
    />
  );
}
