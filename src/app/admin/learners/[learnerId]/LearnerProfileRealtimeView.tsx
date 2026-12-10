'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { LearnerProfileView } from '@/components/admin/LearnerProfileView';
import { useResourceSetRealtime } from '@/lib/realtime/useResourceSetRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchAdminLearnerDetailLiveData } from '@/lib/actions/progress';
import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress, CourseUnlockRecord } from '@/lib/data/progress';
import type { WioaCaseRecord, LearnerProfile, LearnerFundingStatus } from '@/lib/data/wioa';
import type { Credential } from '@/lib/data/credentials';
import type { CriterionReviewData } from '@/lib/data/criterionReview';
import type { CohortOption } from '@/lib/data/cohorts';
import type { HandsOnAttendanceRow } from '@/lib/data/weekly-schedule';

const LEARNER_DETAIL_RESOURCE_TYPES = [
  'Enrollment',
  'CourseUnlock',
  'EvidenceSubmission',
  'CriterionAssessment',
  'WioaCase',
  'WioaCourseCase',
  'WioaDocument',
  'Appointment',
];

interface LearnerProfileRealtimeViewProps {
  userId: string | null;
  learner: LearnerRecord;
  courses: AdminCourse[];
  progress: Record<string, CourseProgress>;
  courseUnlocks: Record<string, CourseUnlockRecord>;
  criteriaCounts: Record<string, number>;
  cohortName: string | null;
  cohortId: string | null;
  cohorts: CohortOption[];
  fundingStatus: LearnerFundingStatus;
  wioaCases: WioaCaseRecord[];
  credentials: Credential[];
  learnerProfile: LearnerProfile | null;
  currentCourse: AdminCourse | null;
  currentCourseCriteriaReview: CriterionReviewData | undefined;
  handsOnAttendance: HandsOnAttendanceRow[];
}

type LiveData = {
  progress: Record<string, CourseProgress>;
  courseUnlocks: Record<string, CourseUnlockRecord>;
  fundingStatus: LearnerFundingStatus;
  wioaCases: WioaCaseRecord[];
  learnerProfile: LearnerProfile | null;
  currentCourse: AdminCourse | null;
  currentCourseCriteriaReview: CriterionReviewData | undefined;
  handsOnAttendance: HandsOnAttendanceRow[];
};

/** Realtime rollout batch extension, `/admin/learners/[learnerId]` — same wrapper pattern as the
 * Dashboard/Review Queue. Learner record, course catalog, cohort options and credentials stay
 * the page's own static server render; everything that changes from Enrollment/CourseUnlock/
 * Evidence/WIOA writes — including the derived `currentCourse`/criteria review, re-derived
 * server-side by `fetchAdminLearnerDetailLiveData` exactly as the page's own initial render does
 * — comes from the live query. Deliberately does not modify `LearnerProfileView` itself. */
export function LearnerProfileRealtimeView({
  userId,
  learner,
  progress,
  courseUnlocks,
  fundingStatus,
  wioaCases,
  learnerProfile,
  currentCourse,
  currentCourseCriteriaReview,
  handsOnAttendance,
  ...rest
}: LearnerProfileRealtimeViewProps) {
  const queryKey = ['adminLearnerDetailLive', learner.id];
  const initialData: LiveData = {
    progress,
    courseUnlocks,
    fundingStatus,
    wioaCases,
    learnerProfile,
    currentCourse,
    currentCourseCriteriaReview,
    handsOnAttendance,
  };

  return (
    <QueryProvider>
      <LearnerProfileRealtimeViewInner
        userId={userId}
        learner={learner}
        queryKey={queryKey}
        initialData={initialData}
        {...rest}
      />
    </QueryProvider>
  );
}

function LearnerProfileRealtimeViewInner({
  userId,
  learner,
  queryKey,
  initialData,
  ...rest
}: Omit<
  LearnerProfileRealtimeViewProps,
  | 'progress'
  | 'courseUnlocks'
  | 'fundingStatus'
  | 'wioaCases'
  | 'learnerProfile'
  | 'currentCourse'
  | 'currentCourseCriteriaReview'
  | 'handsOnAttendance'
> & {
  queryKey: readonly unknown[];
  initialData: LiveData;
}) {
  const { data, isError, error } = useQuery({
    queryKey,
    queryFn: () => fetchAdminLearnerDetailLiveData(learner.id),
    initialData,
  });

  const connectionStatus = useResourceSetRealtime(userId, LEARNER_DETAIL_RESOURCE_TYPES, queryKey);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh this learner's data."
      />
      <LearnerProfileView
        learner={learner}
        progress={data.progress}
        courseUnlocks={data.courseUnlocks}
        fundingStatus={data.fundingStatus}
        wioaCases={data.wioaCases}
        learnerProfile={data.learnerProfile}
        currentCourse={data.currentCourse}
        currentCourseCriteriaReview={data.currentCourseCriteriaReview}
        handsOnAttendance={data.handsOnAttendance}
        {...rest}
      />
    </div>
  );
}
