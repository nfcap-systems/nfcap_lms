'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { ProfileView } from './ProfileView';
import { useResourceSetRealtime } from '@/lib/realtime/useResourceSetRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerCredentialsData } from '@/lib/actions/progress';
import type { AdminCourse } from '@/lib/data/courses';
import type { Credential } from '@/lib/data/credentials';
import type { CourseProgress } from '@/lib/data/progress';

const RESOURCE_TYPES = ['Enrollment', 'CourseUnlock', 'Certificate'] as const;

interface ProfileRealtimeViewProps {
  userId: string | null;
  courses: AdminCourse[];
  progressMap: Record<string, CourseProgress>;
  credentials: Credential[];
  name: string;
  email: string;
  memberSince: string;
}

/** Realtime rollout, Batch 6 (`docs/plans/realtime-sync-architecture-kickoff.md`) — same wrapper
 * pattern as `PortfolioRealtimeView`/`CertificatesRealtimeView`, sharing their
 * `['learnerCredentials', userId]` query key/action so one event invalidates all three at once if
 * more than one happens to be open. `name`/`email`/`memberSince` stay the page's static server
 * render — they come from the auth user, not a live-synced table. Deliberately does not modify
 * `ProfileView` itself. */
export function ProfileRealtimeView({
  userId,
  courses,
  progressMap,
  credentials,
  name,
  email,
  memberSince,
}: ProfileRealtimeViewProps) {
  return (
    <QueryProvider>
      <ProfileRealtimeViewInner
        userId={userId}
        courses={courses}
        initialProgressMap={progressMap}
        initialCredentials={credentials}
        name={name}
        email={email}
        memberSince={memberSince}
      />
    </QueryProvider>
  );
}

function ProfileRealtimeViewInner({
  userId,
  courses,
  initialProgressMap,
  initialCredentials,
  name,
  email,
  memberSince,
}: Omit<ProfileRealtimeViewProps, 'progressMap' | 'credentials'> & {
  initialProgressMap: Record<string, CourseProgress>;
  initialCredentials: Credential[];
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

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your profile."
      />
      <ProfileView
        courses={courses}
        progressMap={data.progressMap}
        credentials={data.credentials}
        name={name}
        email={email}
        memberSince={memberSince}
      />
    </div>
  );
}
