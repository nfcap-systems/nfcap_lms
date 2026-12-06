'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { PortfolioView } from './PortfolioView';
import { useResourceSetRealtime } from '@/lib/realtime/useResourceSetRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerCredentialsData } from '@/lib/actions/progress';
import type { Credential } from '@/lib/data/credentials';
import type { CourseProgress } from '@/lib/data/progress';

const RESOURCE_TYPES = ['Enrollment', 'CourseUnlock', 'Certificate'] as const;

interface PortfolioRealtimeViewProps {
  userId: string | null;
  credentials: Credential[];
  progressMap: Record<string, CourseProgress>;
  shareToken: string | null;
}

/** Realtime rollout, Batch 6 (`docs/plans/realtime-sync-architecture-kickoff.md`) — wraps
 * `PortfolioView` the same way earlier batches wrap their own view: only `credentials`/
 * `awaitingReview` (derived from live `progressMap`, matching the page's own server-side
 * derivation) come from the live query; `shareToken` stays the page's static server render — it's
 * user-generated and already reflected optimistically by its own action
 * (`generatePortfolioShareToken`/`revokePortfolioShareToken`, `src/lib/actions/portfolio.ts`), not
 * something another tab's write changes. Deliberately does not modify `PortfolioView` itself. */
export function PortfolioRealtimeView({
  userId,
  credentials,
  progressMap,
  shareToken,
}: PortfolioRealtimeViewProps) {
  return (
    <QueryProvider>
      <PortfolioRealtimeViewInner
        userId={userId}
        initialCredentials={credentials}
        initialProgressMap={progressMap}
        shareToken={shareToken}
      />
    </QueryProvider>
  );
}

function PortfolioRealtimeViewInner({
  userId,
  initialCredentials,
  initialProgressMap,
  shareToken,
}: {
  userId: string | null;
  initialCredentials: Credential[];
  initialProgressMap: Record<string, CourseProgress>;
  shareToken: string | null;
}) {
  const { data, isError, error } = useQuery({
    queryKey: ['learnerCredentials', userId],
    queryFn: fetchLearnerCredentialsData,
    initialData: {
      progressMap: initialProgressMap,
      credentials: initialCredentials,
      unlockedCourseSlugs: [],
    },
    enabled: Boolean(userId),
  });

  const connectionStatus = useResourceSetRealtime(userId, RESOURCE_TYPES, [
    'learnerCredentials',
    userId,
  ]);

  const awaitingReview = Object.values(data.progressMap).filter(
    (p) => p.evidence?.status === 'pending',
  ).length;

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your portfolio."
      />
      <PortfolioView
        credentials={data.credentials}
        awaitingReview={awaitingReview}
        shareToken={shareToken}
      />
    </div>
  );
}
