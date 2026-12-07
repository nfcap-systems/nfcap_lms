'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { CertificatesView } from './CertificatesView';
import { useResourceSetRealtime } from '@/lib/realtime/useResourceSetRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerCredentialsData } from '@/lib/actions/progress';
import type { AdminCourse } from '@/lib/data/courses';
import type { Credential } from '@/lib/data/credentials';
import type { CourseProgress } from '@/lib/data/progress';

const RESOURCE_TYPES = ['Enrollment', 'CourseUnlock', 'Certificate'] as const;

interface CertificatesRealtimeViewProps {
  userId: string | null;
  pathway: AdminCourse[];
  credentials: Credential[];
  progressMap: Record<string, CourseProgress>;
  unlockedCourseSlugs: string[];
  learnerName: string;
}

/** Realtime rollout, Batch 6 (`docs/plans/realtime-sync-architecture-kickoff.md`) — same wrapper
 * pattern as `PortfolioRealtimeView`, sharing its `['learnerCredentials', userId]` query key/action
 * so a single event invalidates both pages at once if both happen to be open. Deliberately does
 * not modify `CertificatesView` itself. */
export function CertificatesRealtimeView({
  userId,
  pathway,
  credentials,
  progressMap,
  unlockedCourseSlugs,
  learnerName,
}: CertificatesRealtimeViewProps) {
  return (
    <QueryProvider>
      <CertificatesRealtimeViewInner
        userId={userId}
        pathway={pathway}
        initialCredentials={credentials}
        initialProgressMap={progressMap}
        initialUnlockedCourseSlugs={unlockedCourseSlugs}
        learnerName={learnerName}
      />
    </QueryProvider>
  );
}

function CertificatesRealtimeViewInner({
  userId,
  pathway,
  initialCredentials,
  initialProgressMap,
  initialUnlockedCourseSlugs,
  learnerName,
}: Omit<CertificatesRealtimeViewProps, 'credentials' | 'progressMap' | 'unlockedCourseSlugs'> & {
  initialCredentials: Credential[];
  initialProgressMap: Record<string, CourseProgress>;
  initialUnlockedCourseSlugs: string[];
}) {
  const { data, isError, error } = useQuery({
    queryKey: ['learnerCredentials', userId],
    queryFn: fetchLearnerCredentialsData,
    initialData: {
      progressMap: initialProgressMap,
      credentials: initialCredentials,
      unlockedCourseSlugs: initialUnlockedCourseSlugs,
    },
    enabled: Boolean(userId),
  });

  const connectionStatus = useResourceSetRealtime(userId, RESOURCE_TYPES, [
    'learnerCredentials',
    userId,
  ]);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your certificates."
      />
      <CertificatesView
        pathway={pathway}
        credentials={data.credentials}
        progressMap={data.progressMap}
        unlockedCourseSlugs={data.unlockedCourseSlugs}
        learnerName={learnerName}
      />
    </div>
  );
}
