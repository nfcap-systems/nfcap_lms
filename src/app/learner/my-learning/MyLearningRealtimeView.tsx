'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { MyLearningView } from './MyLearningView';
import { useLearnerProgressRealtime } from '@/lib/realtime/useLearnerProgressRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerProgressData } from '@/lib/actions/progress';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress, CourseUnlockRecord } from '@/lib/data/progress';
import type { Credential } from '@/lib/data/credentials';

interface MyLearningRealtimeViewProps {
  userId: string | null;
  pathway: AdminCourse[];
  progressMap: Record<string, CourseProgress>;
  unlockedCourseSlugs: string[];
  credentials: Credential[];
}

/** Realtime rollout, Batch 3 (`docs/plans/realtime-sync-architecture-kickoff.md`) — same wrapper
 * pattern as `LearnerHomeRealtimeView` (`src/app/learner/LearnerHomeRealtimeView.tsx`), reusing the
 * same `['learnerProgress', userId]` query key so a single Enrollment/CourseUnlock event
 * invalidates both pages at once if both happen to be open. Deliberately does not modify
 * `MyLearningView` itself. */
export function MyLearningRealtimeView({
  userId,
  progressMap,
  unlockedCourseSlugs,
  ...rest
}: MyLearningRealtimeViewProps) {
  return (
    <QueryProvider>
      <MyLearningRealtimeViewInner
        userId={userId}
        initialProgressMap={progressMap}
        initialUnlockedCourseSlugs={unlockedCourseSlugs}
        {...rest}
      />
    </QueryProvider>
  );
}

function MyLearningRealtimeViewInner({
  userId,
  initialProgressMap,
  initialUnlockedCourseSlugs,
  ...rest
}: Omit<MyLearningRealtimeViewProps, 'progressMap' | 'unlockedCourseSlugs'> & {
  initialProgressMap: Record<string, CourseProgress>;
  initialUnlockedCourseSlugs: string[];
}) {
  const { data, isError, error } = useQuery({
    queryKey: ['learnerProgress', userId],
    queryFn: fetchLearnerProgressData,
    initialData: {
      progressMap: initialProgressMap,
      courseUnlocks: Object.fromEntries(
        initialUnlockedCourseSlugs.map((slug): [string, CourseUnlockRecord] => [
          slug,
          { source: 'ADMIN_ASSIGNMENT', grantedAt: new Date() },
        ]),
      ),
    },
    enabled: Boolean(userId),
  });

  const connectionStatus = useLearnerProgressRealtime(userId, ['learnerProgress', userId]);
  const unlockedCourseSlugs = Object.keys(data.courseUnlocks);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your course progress."
      />
      <MyLearningView
        progressMap={data.progressMap}
        unlockedCourseSlugs={unlockedCourseSlugs}
        {...rest}
      />
    </div>
  );
}
