'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { HomeView } from './HomeView';
import { useLearnerProgressRealtime } from '@/lib/realtime/useLearnerProgressRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerProgressData } from '@/lib/actions/progress';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress, CourseUnlockRecord } from '@/lib/data/progress';
import type { Credential } from '@/lib/data/credentials';
import type { Announcement } from '@/lib/data/announcements';
import type { CohortDeadlineForLearner } from '@/lib/data/cohorts';
import type { WioaHomeData } from './wioa-home-data';

interface LearnerHomeRealtimeViewProps {
  userId: string | null;
  allCourses: AdminCourse[];
  pathway: AdminCourse[];
  progressMap: Record<string, CourseProgress>;
  unlockedCourseSlugs: string[];
  credentials: Credential[];
  wioaDataPromise: Promise<WioaHomeData | null>;
  announcements: Announcement[];
  cohortDeadlines: CohortDeadlineForLearner[];
  firstName: string;
}

/** Realtime rollout, Batch 3 (`docs/plans/realtime-sync-architecture-kickoff.md`) — wraps `HomeView`
 * the same way Batch 1's `CoordinatorCaseListRealtimeView` wraps `WioaCaseListView`: only
 * `progressMap`/`unlockedCourseSlugs` (the two props that change from Enrollment/CourseUnlock
 * writes) come from the live query; everything else stays the page's own static server render.
 * Deliberately does not modify `HomeView` itself. */
export function LearnerHomeRealtimeView({
  userId,
  progressMap,
  unlockedCourseSlugs,
  ...rest
}: LearnerHomeRealtimeViewProps) {
  return (
    <QueryProvider>
      <LearnerHomeRealtimeViewInner
        userId={userId}
        initialProgressMap={progressMap}
        initialUnlockedCourseSlugs={unlockedCourseSlugs}
        {...rest}
      />
    </QueryProvider>
  );
}

function LearnerHomeRealtimeViewInner({
  userId,
  initialProgressMap,
  initialUnlockedCourseSlugs,
  ...rest
}: Omit<LearnerHomeRealtimeViewProps, 'progressMap' | 'unlockedCourseSlugs'> & {
  initialProgressMap: Record<string, CourseProgress>;
  initialUnlockedCourseSlugs: string[];
}) {
  const { data, isError, error } = useQuery({
    queryKey: ['learnerProgress', userId],
    queryFn: fetchLearnerProgressData,
    // The real shape is `{ progressMap, courseUnlocks: Record<slug, CourseUnlockRecord> }`, but
    // only the keys are ever read (`Object.keys` below) — reconstructing `courseUnlocks` from the
    // page's own `unlockedCourseSlugs: string[]` prop with placeholder values avoids carrying a
    // second initial-data prop through the server render just to round-trip the same keys.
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
      <HomeView
        progressMap={data.progressMap}
        unlockedCourseSlugs={unlockedCourseSlugs}
        {...rest}
      />
    </div>
  );
}
