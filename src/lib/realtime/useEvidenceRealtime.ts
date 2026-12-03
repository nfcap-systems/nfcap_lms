'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel, type RealtimeConnectionStatus } from './useRealtimeChannel';
import type { RealtimeResourceEvent } from './types';

/** Phase 3 rollout, Learner Course Evidence slice (`docs/plans/realtime-sync-architecture-kickoff.md`).
 * Invalidates the TanStack Query key `/learner/courses/[courseId]/evidence` owns for this one
 * course's evidence data, on either resource type that page reads live:
 *
 * - `EvidenceSubmission` — the overall submission (status, overall reviewer note).
 * - `CriterionAssessment` — a per-criterion verdict on that submission.
 *
 * Matched by `resourceType` alone, no id check — same reasoning as `useWioaFundingRealtime`'s own
 * comment: this trigger's recipient set (`20261202110000_add_evidence_realtime_broadcast`) is
 * ADMIN role-wide plus the submission's own learner only, so any such event arriving on *this*
 * learner's own private topic necessarily belongs to one of their own submissions by
 * construction. The payload also carries no `courseId`/`enrollmentId` to check against even if we
 * wanted to (ids + a timestamp only, per the module's "no PII, no row data" convention) — the only
 * possible false-positive is "one of my other courses' evidence changed while I'm looking at
 * this one," which costs one harmless extra refetch scoped to the currently open course, not a
 * wrong result for it. */
export function useEvidenceRealtime(
  userId: string | null,
  courseSlug: string,
): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    if (
      event.resourceType === 'EvidenceSubmission' ||
      event.resourceType === 'CriterionAssessment'
    ) {
      queryClient.invalidateQueries({ queryKey: ['evidenceData', userId, courseSlug] });
    }
  });
}
