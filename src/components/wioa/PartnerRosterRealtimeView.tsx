'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { PartnerRosterView } from './PartnerRosterView';
import { useWioaCaseListRealtime } from '@/lib/realtime/useWioaCaseRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchWioaRosterForPartner } from '@/lib/actions/wioa';

type PartnerRoster = Awaited<ReturnType<typeof fetchWioaRosterForPartner>>;

interface PartnerRosterRealtimeViewProps {
  userId: string;
  initialRoster: PartnerRoster;
}

/** Batch extension of the Realtime rollout to `/partner` — same mechanism as
 * `CoordinatorCaseListRealtimeView`, see that file's comment. Deliberately does not modify
 * `PartnerRosterView` itself. */
export function PartnerRosterRealtimeView({ userId, initialRoster }: PartnerRosterRealtimeViewProps) {
  return (
    <QueryProvider>
      <PartnerRosterRealtimeViewInner userId={userId} initialRoster={initialRoster} />
    </QueryProvider>
  );
}

function PartnerRosterRealtimeViewInner({
  userId,
  initialRoster,
}: PartnerRosterRealtimeViewProps) {
  const {
    data: roster,
    isError,
    error,
  } = useQuery({
    queryKey: ['wioaCases', 'partner', userId],
    queryFn: fetchWioaRosterForPartner,
    initialData: initialRoster,
  });

  const connectionStatus = useWioaCaseListRealtime(userId, ['wioaCases', 'partner', userId]);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your case list."
      />
      <PartnerRosterView
        rows={roster.rows}
        followUpQueue={roster.followUpQueue}
        phaseCounts={roster.phaseCounts}
        documentReadiness={roster.documentReadiness}
      />
    </div>
  );
}
