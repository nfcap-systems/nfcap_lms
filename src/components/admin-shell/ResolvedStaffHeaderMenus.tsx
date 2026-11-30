import { getAuthUser } from '@/lib/supabase/server';
import { getNotificationsForUser, getUnreadNotificationCount } from '@/lib/data/notifications';
import { StaffNotificationsBell } from './StaffNotificationsBell';
import { HeaderAccountMenu } from './HeaderAccountMenu';

/** Server-only data boundary around both the notifications bell and the account menu, rendered
 * under ONE shared `<Suspense>` in each staff layout (/admin, /coordinator, /partner) — replaces
 * the previous two separate components (ResolvedAccountMenu, ResolvedStaffNotifications), each
 * under its own `<Suspense>`.
 *
 * Found 2026-11-30 diagnosing a pre-existing, already-documented bug (`docs/build/
 * DEFECTS_AND_HARDENING.md` D-1 — "resumable slots" `cacheComponents` mismatch) that fires on
 * every dynamic `[param]` route under any of these three layouts, confirmed via a stripped-down
 * page rendering nothing but its own route param — meaning the two separate Suspense boundaries
 * these layouts previously had, nested alongside a third dynamic hole from the page itself, is
 * more dynamic-hole nesting than Next 16.3.4's PPR resume mechanism can reliably reassemble. A
 * page-level `export const instant = false` opt-out was tried and confirmed NOT to fix it (the
 * bug is in the layout, not the page). Collapsing these two layout-level holes into one is the
 * scoped fix for that — same reasoning as the two components this replaces (don't drag the
 * header's static chrome into a dynamic/postponed boundary), just one boundary instead of two. */
export async function ResolvedStaffHeaderMenus({ accountHref }: { accountHref: string }) {
  const user = await getAuthUser();
  const userName = typeof user?.user_metadata?.name === 'string' ? user.user_metadata.name : '';
  const userEmail = user?.email ?? '';
  const [notifications, unreadCount] = user
    ? await Promise.all([getNotificationsForUser(user.id), getUnreadNotificationCount(user.id)])
    : [[], 0];

  return (
    <>
      <StaffNotificationsBell notifications={notifications} unreadCount={unreadCount} />
      <HeaderAccountMenu name={userName} email={userEmail} accountHref={accountHref} />
    </>
  );
}
