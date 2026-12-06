'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { LearnersRosterView } from './LearnersRosterView';
import { useLearnerProgressRealtime } from '@/lib/realtime/useLearnerProgressRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerRosterProgressData } from '@/lib/actions/progress';
import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { LearnerFundingStatus } from '@/lib/data/wioa';

interface LearnersRosterRealtimeViewProps {
  userId: string | null;
  learners: LearnerRecord[];
  courses: AdminCourse[];
  progressByLearner: Record<string, Record<string, CourseProgress>>;
  cohortMembershipByLearner: Map<string, { cohortId: string; cohortName: string }>;
  fundingStatusByLearner: Record<string, LearnerFundingStatus>;
  fundedCaseCount: number;
}

/** Realtime rollout, Batch 3 (`docs/plans/realtime-sync-architecture-kickoff.md`) — same wrapper
 * pattern as `CoordinatorCaseListRealtimeView`. Only `progressByLearner` (the one piece of this
 * roster that changes from Enrollment/CourseUnlock writes) comes from the live query; roster
 * membership, cohort data, and funding status stay the page's own static server render.
 * Deliberately does not modify `LearnersRosterView` itself. */
export function LearnersRosterRealtimeView({
  userId,
  learners,
  progressByLearner,
  ...rest
}: LearnersRosterRealtimeViewProps) {
  const learnerIds = learners.map((l) => l.id);

  return (
    <QueryProvider>
      <LearnersRosterRealtimeViewInner
        userId={userId}
        learners={learners}
        learnerIds={learnerIds}
        initialProgressByLearner={progressByLearner}
        {...rest}
      />
    </QueryProvider>
  );
}

function LearnersRosterRealtimeViewInner({
  userId,
  learners,
  learnerIds,
  initialProgressByLearner,
  ...rest
}: Omit<LearnersRosterRealtimeViewProps, 'progressByLearner'> & {
  learnerIds: string[];
  initialProgressByLearner: Record<string, Record<string, CourseProgress>>;
}) {
  const {
    data: progressByLearner,
    isError,
    error,
  } = useQuery({
    queryKey: ['learnerRosterProgress', learnerIds],
    queryFn: () => fetchLearnerRosterProgressData(learnerIds),
    initialData: initialProgressByLearner,
  });

  const connectionStatus = useLearnerProgressRealtime(userId, [
    'learnerRosterProgress',
    learnerIds,
  ]);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh learner progress."
      />
      <LearnersRosterView learners={learners} progressByLearner={progressByLearner} {...rest} />
    </div>
  );
}
