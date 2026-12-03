'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { PartnerTraineeDetailView, type TraineeCourseProgress } from './PartnerTraineeDetailView';
import { useWioaCaseRealtime } from '@/lib/realtime/useWioaCaseRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchWioaCaseDetailForCoordinator } from '@/lib/actions/wioa';
import type { WioaCaseDetail } from '@/lib/data/wioa';

interface PartnerCaseRealtimeViewProps {
  caseId: string;
  userId: string;
  initialCase: WioaCaseDetail;
  courseProgress: TraineeCourseProgress[];
}

/**
 * Real-time rollout, Phase 3 (`docs/plans/realtime-sync-architecture-kickoff.md`'s Event
 * Ownership Matrix, `PartnerLearnerDetailView` row) — second slice, reusing the pilot's
 * `WioaCase` trigger/hook/payload exactly as-is. No new migration: the existing
 * `wioa_case_broadcast_status_change` trigger already mirrors `wioa_case_select`'s own USING
 * clause, which already includes the case's assigned partner staff member, so this wrapper only
 * needs client-side wiring. `fetchWioaCaseDetailForCoordinator` is misnamed but role-generic —
 * it calls `requireMasterCaseAccess`, which already branches on Coordinator vs. Partner Staff.
 * Deliberately does not modify `PartnerTraineeDetailView` itself.
 */
export function PartnerCaseRealtimeView(props: PartnerCaseRealtimeViewProps) {
  return (
    <QueryProvider>
      <PartnerCaseRealtimeViewInner {...props} />
    </QueryProvider>
  );
}

function PartnerCaseRealtimeViewInner({
  caseId,
  userId,
  initialCase,
  courseProgress,
}: PartnerCaseRealtimeViewProps) {
  const queryClient = useQueryClient();

  const {
    data: wioaCase,
    isError,
    error,
  } = useQuery({
    queryKey: ['wioaCaseDetail', caseId],
    queryFn: () => fetchWioaCaseDetailForCoordinator(caseId),
    initialData: initialCase,
  });

  // Same `router.refresh()`-doesn't-reach-an-already-mounted-query gap fixed in
  // `CoordinatorCaseRealtimeView` — `PartnerTraineeDetailView`'s own action handlers (note save,
  // reminder send) call `router.refresh()`, so this re-syncs the cache from the fresh
  // server-rendered prop on every value change.
  useEffect(() => {
    queryClient.setQueryData(['wioaCaseDetail', caseId], initialCase);
  }, [caseId, initialCase, queryClient]);

  const connectionStatus = useWioaCaseRealtime(userId, caseId);

  if (!wioaCase) return null;

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh this trainee's case."
      />
      <PartnerTraineeDetailView wioaCase={wioaCase} courseProgress={courseProgress} />
    </div>
  );
}
