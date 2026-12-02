'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { WioaCaseDetailView } from './WioaCaseDetailView';
import { useWioaCaseRealtime } from '@/lib/realtime/useWioaCaseRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchWioaCaseDetailForCoordinator } from '@/lib/actions/wioa';
import type { WioaCaseDetail } from '@/lib/data/wioa';
import type { LearnerRecord } from '@/lib/data/learners';

interface CoordinatorCaseRealtimeViewProps {
  caseId: string;
  userId: string;
  initialCase: WioaCaseDetail;
  partnerStaffRoster: LearnerRecord[];
}

/**
 * Real-time pilot wrapper for the Coordinator case-detail route
 * (`docs/plans/realtime-sync-architecture-kickoff.md`). Deliberately does **not** modify
 * `WioaCaseDetailView` itself, which is also rendered as-is for `/partner` — that route and its
 * props stay exactly as they are today. This component only wraps the Coordinator page's own
 * render with a scoped TanStack Query cache (seeded from the server-rendered `initialCase`, per
 * Decision 3) plus a real-time subscription that invalidates it on a matching Broadcast event.
 */
export function CoordinatorCaseRealtimeView(props: CoordinatorCaseRealtimeViewProps) {
  return (
    <QueryProvider>
      <CoordinatorCaseRealtimeViewInner {...props} />
    </QueryProvider>
  );
}

function CoordinatorCaseRealtimeViewInner({
  caseId,
  userId,
  initialCase,
  partnerStaffRoster,
}: CoordinatorCaseRealtimeViewProps) {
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

  // `WioaCaseDetailView`'s own action handlers (funding/eligibility advance, document review,
  // etc.) call `router.refresh()`, not a query invalidation — that re-renders this component's
  // server-rendered ancestor and hands down a fresh `initialCase` prop, but `useQuery`'s
  // `initialData` is only consulted when the cache is empty, so a `router.refresh()` alone would
  // never reach an already-mounted query's cached data. Re-syncing on every new `initialCase`
  // closes that gap without touching the shared `WioaCaseDetailView`.
  useEffect(() => {
    queryClient.setQueryData(['wioaCaseDetail', caseId], initialCase);
  }, [queryClient, caseId, initialCase]);

  const connectionStatus = useWioaCaseRealtime(userId, caseId);

  if (!wioaCase) return null;

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh this case."
      />
      <WioaCaseDetailView
        wioaCase={wioaCase}
        basePath="/coordinator"
        partnerStaffRoster={partnerStaffRoster}
      />
    </div>
  );
}
