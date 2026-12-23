'use client';

import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { GlobalSearch } from '@/components/layout/GlobalSearch';
import { SidebarTrigger } from '@/components/admin-ui/sidebar';
import { AdminAskAI } from './AdminAskAI';
import { adminNav, type NavEntry } from '@/lib/nav';

/** ADM01-Shell's `.hdr` row — collapse icon, divider, search pill on the left; the notifications
 * bell on the right (no header-level account menu — see the removal note on
 * ResolvedStaffHeaderMenus; the sidebar footer's NavUser is the one account menu now). No page
 * title lives in this bar on any board; each page's own heading/greeting is in its `.pagehdr`,
 * inside the body below (see DashboardView). */
export function AdminHeader({
  headerMenus,
  navItems = adminNav,
  showInbox = false,
  showAssistant = false,
}: {
  /** A single `<Suspense>`-wrapped `ResolvedStaffHeaderMenus` from the layout — kept as a slot
   * rather than fetched here so this static chrome (search bar, the header's own border) never
   * has to wait on `getAuthUser()`. See CLAUDE.md performance rule #1 and the comment on
   * ResolvedStaffHeaderMenus for why: an admin layout awaiting the user directly used to make
   * Next's Partial Prerendering treat the whole header/sidebar as one dynamic unit, which could
   * cache an incomplete first-request render and serve it to everyone until it revalidated —
   * that's what caused the sidebar border/Quick Create button to intermittently go missing on
   * first load. Was two separate slots (accountMenu/notificationsMenu, each its own `<Suspense>`)
   * until 2026-11-30, merged into one to fix D-1 (docs/build/DEFECTS_AND_HARDENING.md) — three
   * nested dynamic holes (these two plus any dynamic page segment) was more than Next 16.3.4's
   * PPR resume mechanism could reliably reassemble; two is apparently within its limits. Now
   * resolves only the notifications bell (2026-12-01 — the account menu half was removed as a
   * duplicate of the sidebar's NavUser), but stays a slot for the same reason. */
  headerMenus: ReactNode;
  /** Defaults to today's Admin nav — coordinator/partner pass their own so the search bar's
   * "Go to" shortcuts match the sidebar they actually have, not Admin's. */
  navItems?: NavEntry[];
  /** Admin only — placeholder Inbox icon (no route yet) shown before the bell. */
  showInbox?: boolean;
  /** Admin layout only — the AI assistant button (AI02a). */
  showAssistant?: boolean;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
      {/* Desktop toggle is the round edge button in SidebarRail; this is the mobile sheet opener. */}
      <SidebarTrigger className="-ml-1 md:hidden" />
      <GlobalSearch variant="bar" navItems={navItems} />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {showAssistant && <AdminAskAI />}
        {showInbox && (
          <button
            type="button"
            disabled
            aria-label="Inbox"
            title="Inbox — not yet built"
            className="flex h-8 w-8 cursor-not-allowed items-center justify-center rounded-md text-muted-foreground"
          >
            <Icon name="mail" className="h-4 w-4" />
          </button>
        )}
        {headerMenus}
      </div>
    </header>
  );
}
