'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { ExploreView } from './ExploreView';
import { useLearnerProgressRealtime } from '@/lib/realtime/useLearnerProgressRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerProgressData } from '@/lib/actions/progress';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress, CourseUnlockRecord } from '@/lib/data/progress';

interface ExploreRealtimeViewProps {
  userId: string | null;
  courses: AdminCourse[];
  progressMap: Record<string, CourseProgress>;
  unlocks: Record<string, CourseUnlockRecord>;
}

/** Realtime rollout, Batch 6 (`docs/plans/realtime-sync-architecture-kickoff.md`) — same wrapper
 * pattern as `LearnerHomeRealtimeView`/`MyLearningRealtimeView`, reusing the same
 * `['learnerProgress', userId]` query key/action so an Enrollment/CourseUnlock event invalidates
 * all three at once if more than one happens to be open. Deliberately does not modify
 * `ExploreView` itself. */
export function ExploreRealtimeView({
  userId,
  courses,
  progressMap,
  unlocks,
}: ExploreRealtimeViewProps) {
  return (
    <QueryProvider>
      <ExploreRealtimeViewInner
        userId={userId}
        courses={courses}
        initialProgressMap={progressMap}
        initialUnlocks={unlocks}
      />
    </QueryProvider>
  );
}

function ExploreRealtimeViewInner({
  userId,
  courses,
  initialProgressMap,
  initialUnlocks,
}: {
  userId: string | null;
  courses: AdminCourse[];
  initialProgressMap: Record<string, CourseProgress>;
  initialUnlocks: Record<string, CourseUnlockRecord>;
}) {
  const { data, isError, error } = useQuery({
    queryKey: ['learnerProgress', userId],
    queryFn: fetchLearnerProgressData,
    initialData: { progressMap: initialProgressMap, courseUnlocks: initialUnlocks },
    enabled: Boolean(userId),
  });

  const connectionStatus = useLearnerProgressRealtime(userId, ['learnerProgress', userId]);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your course progress."
      />
      <ExploreView courses={courses} progressMap={data.progressMap} unlocks={data.courseUnlocks} />
    </div>
  );
}
