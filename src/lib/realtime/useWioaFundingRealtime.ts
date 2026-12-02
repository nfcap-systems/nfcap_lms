'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel, type RealtimeConnectionStatus } from './useRealtimeChannel';
import type { RealtimeResourceEvent } from './types';

/** Phase 3 rollout, Learner Funding slice (`docs/plans/realtime-sync-architecture-kickoff.md`).
 * Invalidates the single TanStack Query key `/learner/funding` owns for the signed-in learner's
 * own funding data, on any of the three resource types that page now reads live:
 *
 * - `WioaCase` — the master eligibility case; matched by `event.id === masterCaseId`, same as
 *   the Coordinator/Partner pilot, since this broadcast's recipient list spans every
 *   ADMIN/Coordinator for every case (role-wide), not just this one.
 * - `WioaCourseCase` / `WioaDocument` — matched by `resourceType` alone, no id check. Unlike
 *   `WioaCase`, a learner is never a recipient of another learner's course-case or document
 *   event (`20261202090000_add_wioa_funding_realtime_broadcast`'s recipient computation only
 *   includes a specific case's own learner/assigned Partner Staff, plus every ADMIN/Coordinator
 *   role-wide) — so any such event arriving on *this* learner's own private topic necessarily
 *   belongs to their own single master case by construction. The event payload also has no
 *   `masterCaseId` field to check against even if we wanted to (ids + a timestamp only, per the
 *   module's "no PII, no row data" payload convention).
 */
export function useWioaFundingRealtime(
  userId: string | null,
  masterCaseId: string | null,
): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    const matches =
      (event.resourceType === 'WioaCase' && event.id === masterCaseId) ||
      event.resourceType === 'WioaCourseCase' ||
      event.resourceType === 'WioaDocument';
    if (matches) {
      queryClient.invalidateQueries({ queryKey: ['wioaFundingData', userId] });
    }
  });
}
