'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { WioaCaseListView } from './WioaCaseListView';
import { useWioaCaseListRealtime } from '@/lib/realtime/useWioaCaseRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchWioaCasesForCoordinatorList } from '@/lib/actions/wioa';
import type { WioaCaseSummary } from '@/lib/data/wioa';
import type { LearnerRecord } from '@/lib/data/learners';

interface CoordinatorCaseListRealtimeViewProps {
  userId: string;
  initialCases: WioaCaseSummary[];
  partnerStaffRoster: LearnerRecord[];
}

/** Batch extension of the Realtime rollout to `/coordinator`'s own list — the gap the Event
 * Ownership Matrix (`docs/plans/realtime-sync-architecture-kickoff.md`) never covered: a learner
 * requesting course funding creates a `WioaCourseCase` row that only every already-open case
 * *detail* view picked up live, never this roster. Same trigger/topic, no new migration — only a
 * new list-scoped query + hook (`useWioaCaseListRealtime`). Deliberately does not modify
 * `WioaCaseListView` itself. */
export function CoordinatorCaseListRealtimeView(props: CoordinatorCaseListRealtimeViewProps) {
  return (
    <QueryProvider>
      <CoordinatorCaseListRealtimeViewInner {...props} />
    </QueryProvider>
  );
}

function CoordinatorCaseListRealtimeViewInner({
  userId,
  initialCases,
  partnerStaffRoster,
}: CoordinatorCaseListRealtimeViewProps) {
  const {
    data: cases,
    isError,
    error,
  } = useQuery({
    queryKey: ['wioaCases', 'coordinator'],
    queryFn: fetchWioaCasesForCoordinatorList,
    initialData: initialCases,
  });

  const connectionStatus = useWioaCaseListRealtime(userId, ['wioaCases', 'coordinator']);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh the case list."
      />
      <WioaCaseListView
        cases={cases}
        basePath="/coordinator"
        partnerStaffRoster={partnerStaffRoster}
      />
    </div>
  );
}
