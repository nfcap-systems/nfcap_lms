'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel, type RealtimeConnectionStatus } from './useRealtimeChannel';
import type { RealtimeResourceEvent } from './types';

/** The one WIOA-specific piece of this pilot — everything it depends on
 * (`useRealtimeChannel`, the Broadcast event shape) is generic. Invalidates the TanStack Query
 * key the Coordinator/Partner case-detail view owns for this case; the actual refetch goes
 * through `fetchWioaCaseDetailForCoordinator`/`fetchWioaCaseDetailForPartner`
 * (`src/lib/actions/wioa.ts`), i.e. the same authorized, RLS-backed data path the page's own
 * server-side initial render uses. Returns the underlying connection status so the view can show
 * it instead of silently going stale.
 *
 * Also invalidates on `WioaCourseCase`/`WioaDocument` events (added by
 * `20261202090000_add_wioa_funding_realtime_broadcast` for the Learner Funding slice) — this
 * view's own `wioaCaseDetail` query includes both (`WioaCaseDetailView`'s documents/funding
 * cards), so leaving this hook matching only `WioaCase` left those two tables' changes
 * permanently invisible here, found via live two-tab browser verification 2026-12-02
 * (`docs/plans/realtime-sync-architecture-kickoff.md`). Matched by `resourceType` alone, not by
 * id — same payload-shape constraint and the same accepted tradeoff as
 * `useWioaFundingRealtime`'s own comment: the payload carries the document/course-case's own id,
 * never `masterCaseId`, so an ADMIN/Coordinator (a role-wide recipient for every case) occasionally
 * invalidates this query for an unrelated case's event, costing one harmless extra refetch rather
 * than a wrong or stale result. */
export function useWioaCaseRealtime(
  userId: string | null,
  caseId: string,
): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    const matches =
      (event.resourceType === 'WioaCase' && event.id === caseId) ||
      event.resourceType === 'WioaCourseCase' ||
      event.resourceType === 'WioaDocument' ||
      // Batch 2 (2026-12-04): WioaCaseDetailView already renders `wioaCase.appointments` — this
      // table just never had a trigger. Matched by resourceType alone, same accepted tradeoff as
      // WioaCourseCase/WioaDocument above.
      event.resourceType === 'Appointment';
    if (matches) {
      queryClient.invalidateQueries({ queryKey: ['wioaCaseDetail', caseId] });
    }
  });
}

/** List-level counterpart for a roster/queue view (no single `caseId` to match against) — a
 * Coordinator's "All Cases", "Stalled Cases", or a Partner Staff member's "My Cases" list. Reuses
 * the exact same triggers/topic as `useWioaCaseRealtime`; there is no new migration here. Matches
 * by `resourceType` alone, same accepted tradeoff as that hook's own `WioaCourseCase`/
 * `WioaDocument` branch — the payload never carries enough to filter further, and the recipient
 * list is already role/assignment-scoped at emission time, so an extra invalidation is harmless. */
export function useWioaCaseListRealtime(
  userId: string | null,
  queryKey: readonly unknown[],
): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    if (
      event.resourceType === 'WioaCase' ||
      event.resourceType === 'WioaCourseCase' ||
      event.resourceType === 'WioaDocument' ||
      // Batch 5 (realtime-sync-architecture-kickoff.md): /coordinator/reports and /partner/reports
      // both read each case's next-appointment (`appointments: { where: { completedAt: null } }`
      // in getWioaReportingSummary) — same gap useWioaCaseRealtime's own Appointment branch fixed
      // for case detail.
      event.resourceType === 'Appointment'
    ) {
      queryClient.invalidateQueries({ queryKey });
    }
  });
}
