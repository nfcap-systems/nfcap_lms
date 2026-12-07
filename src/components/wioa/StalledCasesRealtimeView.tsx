'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { StalledCasesView } from './StalledCasesView';
import { useWioaCaseListRealtime } from '@/lib/realtime/useWioaCaseRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchStalledCasesForCoordinator } from '@/lib/actions/wioa';
import type { StalledCase } from '@/lib/data/wioa';

interface StalledCasesRealtimeViewProps {
  userId: string;
  initialStalled: StalledCase[];
  initialTotalCaseCount: number;
}

/** Batch extension of the Realtime rollout to `/coordinator/stalled` — same mechanism as
 * `CoordinatorCaseListRealtimeView`, see that file's comment. Deliberately does not modify
 * `StalledCasesView` itself. */
export function StalledCasesRealtimeView({
  userId,
  initialStalled,
  initialTotalCaseCount,
}: StalledCasesRealtimeViewProps) {
  return (
    <QueryProvider>
      <StalledCasesRealtimeViewInner
        userId={userId}
        initialStalled={initialStalled}
        initialTotalCaseCount={initialTotalCaseCount}
      />
    </QueryProvider>
  );
}

function StalledCasesRealtimeViewInner({
  userId,
  initialStalled,
  initialTotalCaseCount,
}: StalledCasesRealtimeViewProps) {
  const {
    data,
    isError,
    error,
  } = useQuery({
    queryKey: ['wioaCases', 'coordinator', 'stalled'],
    queryFn: fetchStalledCasesForCoordinator,
    initialData: { stalled: initialStalled, totalCaseCount: initialTotalCaseCount },
  });

  const connectionStatus = useWioaCaseListRealtime(userId, ['wioaCases', 'coordinator', 'stalled']);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh the stalled-case list."
      />
      <StalledCasesView cases={data.stalled} totalCaseCount={data.totalCaseCount} />
    </div>
  );
}
