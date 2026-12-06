'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { WioaReportsView } from './WioaReportsView';
import { useWioaCaseListRealtime } from '@/lib/realtime/useWioaCaseRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import {
  fetchWioaReportingSummaryForCoordinator,
  fetchWioaReportingSummaryForPartner,
} from '@/lib/actions/wioa';
import type { WioaReportingSummary } from '@/lib/data/wioa';

interface WioaReportsRealtimeViewProps {
  userId: string | null;
  initialSummary: WioaReportingSummary;
  basePath: '/coordinator' | '/partner';
}

/** Realtime rollout, Batch 5 (`docs/plans/realtime-sync-architecture-kickoff.md`) — same wrapper
 * pattern as `CoordinatorCaseListRealtimeView`/`PartnerRosterRealtimeView`. Reuses
 * `useWioaCaseListRealtime` (WioaCase/WioaCourseCase/WioaDocument/Appointment) since this report
 * reads exactly the same tables, just aggregated differently — no new hook, no new migration.
 * Deliberately does not modify `WioaReportsView` itself. `basePath` picks the role-scoped action
 * (viewer context differs per role; data shape doesn't). */
export function WioaReportsRealtimeView({
  userId,
  initialSummary,
  basePath,
}: WioaReportsRealtimeViewProps) {
  return (
    <QueryProvider>
      <WioaReportsRealtimeViewInner
        userId={userId}
        initialSummary={initialSummary}
        basePath={basePath}
      />
    </QueryProvider>
  );
}

function WioaReportsRealtimeViewInner({
  userId,
  initialSummary,
  basePath,
}: WioaReportsRealtimeViewProps) {
  const queryKey = ['wioaReportingSummary', basePath];
  const fetchSummary =
    basePath === '/coordinator'
      ? fetchWioaReportingSummaryForCoordinator
      : fetchWioaReportingSummaryForPartner;

  const {
    data: summary,
    isError,
    error,
  } = useQuery({
    queryKey,
    queryFn: fetchSummary,
    initialData: initialSummary,
  });

  const connectionStatus = useWioaCaseListRealtime(userId, queryKey);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh the reports."
      />
      <WioaReportsView summary={summary} basePath={basePath} />
    </div>
  );
}
