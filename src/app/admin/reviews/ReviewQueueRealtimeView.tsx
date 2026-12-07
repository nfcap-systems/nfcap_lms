'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { ReviewQueueView } from './ReviewQueueView';
import { useResourceSetRealtime } from '@/lib/realtime/useResourceSetRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchLearnerRosterProgressData } from '@/lib/actions/progress';
import { buildReviewQueue } from '@/lib/review-queue';
import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';

const REVIEW_QUEUE_RESOURCE_TYPES = [
  'Enrollment',
  'CourseUnlock',
  'EvidenceSubmission',
  'CriterionAssessment',
];

interface ReviewQueueRealtimeViewProps {
  userId: string | null;
  learners: LearnerRecord[];
  courses: AdminCourse[];
  progressByLearner: Record<string, Record<string, CourseProgress>>;
}

/** Realtime rollout batch extension, `/admin/reviews` — same wrapper pattern as
 * `LearnersRosterRealtimeView`. Roster and course catalog stay the page's own static server
 * render; only `progressByLearner` (what the review queue is built from, via `buildReviewQueue`)
 * comes from the live query. Deliberately does not modify `ReviewQueueView` itself. */
export function ReviewQueueRealtimeView({
  userId,
  learners,
  courses,
  progressByLearner,
}: ReviewQueueRealtimeViewProps) {
  const learnerIds = learners.map((l) => l.id);

  return (
    <QueryProvider>
      <ReviewQueueRealtimeViewInner
        userId={userId}
        learners={learners}
        courses={courses}
        learnerIds={learnerIds}
        initialProgressByLearner={progressByLearner}
      />
    </QueryProvider>
  );
}

function ReviewQueueRealtimeViewInner({
  userId,
  learners,
  courses,
  learnerIds,
  initialProgressByLearner,
}: {
  userId: string | null;
  learners: LearnerRecord[];
  courses: AdminCourse[];
  learnerIds: string[];
  initialProgressByLearner: Record<string, Record<string, CourseProgress>>;
}) {
  const queryKey = ['adminReviewQueueProgress', learnerIds];
  const {
    data: progressByLearner,
    isError,
    error,
  } = useQuery({
    queryKey,
    queryFn: () => fetchLearnerRosterProgressData(learnerIds),
    initialData: initialProgressByLearner,
  });

  const connectionStatus = useResourceSetRealtime(userId, REVIEW_QUEUE_RESOURCE_TYPES, queryKey);

  const { pending, approvedToday, rejectedToday } = buildReviewQueue(
    learners,
    courses,
    progressByLearner,
  );

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh the review queue."
      />
      <ReviewQueueView rows={pending} approvedToday={approvedToday} rejectedToday={rejectedToday} />
    </div>
  );
}
