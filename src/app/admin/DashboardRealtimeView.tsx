'use client';

import { useQuery } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { DashboardView } from './DashboardView';
import { useResourceSetRealtime } from '@/lib/realtime/useResourceSetRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchAdminDashboardLiveData } from '@/lib/actions/progress';
import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { UpcomingAppointment, LearnerFundingStatus } from '@/lib/data/wioa';

const DASHBOARD_RESOURCE_TYPES = [
  'Enrollment',
  'CourseUnlock',
  'EvidenceSubmission',
  'CriterionAssessment',
  'WioaCase',
  'WioaCourseCase',
  'WioaDocument',
  'Appointment',
];

interface DashboardRealtimeViewProps {
  userId: string | null;
  courses: AdminCourse[];
  learners: LearnerRecord[];
  progressByLearner: Record<string, Record<string, CourseProgress>>;
  upcomingAppointments: UpcomingAppointment[];
  fundingStatusByLearner: Record<string, LearnerFundingStatus>;
  fundedCaseCount: number;
  adminName: string;
}

/** Realtime rollout batch extension, `/admin` (Dashboard) — same wrapper pattern as
 * `CoordinatorCaseListRealtimeView`/`LearnersRosterRealtimeView`. Course catalog, roster
 * membership, and admin name stay the page's own static server render; everything that actually
 * changes from Enrollment/CourseUnlock/Evidence/WIOA writes comes from the live query.
 * Deliberately does not modify `DashboardView` itself. */
export function DashboardRealtimeView({
  userId,
  learners,
  progressByLearner,
  upcomingAppointments,
  fundingStatusByLearner,
  fundedCaseCount,
  ...rest
}: DashboardRealtimeViewProps) {
  const learnerIds = learners.map((l) => l.id);

  return (
    <QueryProvider>
      <DashboardRealtimeViewInner
        userId={userId}
        learners={learners}
        learnerIds={learnerIds}
        initialData={{
          progressByLearner,
          upcomingAppointments,
          fundingStatusByLearner,
          fundedCaseCount,
        }}
        {...rest}
      />
    </QueryProvider>
  );
}

function DashboardRealtimeViewInner({
  userId,
  learners,
  learnerIds,
  initialData,
  ...rest
}: Omit<
  DashboardRealtimeViewProps,
  'progressByLearner' | 'upcomingAppointments' | 'fundingStatusByLearner' | 'fundedCaseCount'
> & {
  learnerIds: string[];
  initialData: {
    progressByLearner: Record<string, Record<string, CourseProgress>>;
    upcomingAppointments: UpcomingAppointment[];
    fundingStatusByLearner: Record<string, LearnerFundingStatus>;
    fundedCaseCount: number;
  };
}) {
  const queryKey = ['adminDashboardLive', learnerIds];
  const { data, isError, error } = useQuery({
    queryKey,
    queryFn: () => fetchAdminDashboardLiveData(learnerIds),
    initialData,
  });

  const connectionStatus = useResourceSetRealtime(userId, DASHBOARD_RESOURCE_TYPES, queryKey);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh the dashboard."
      />
      <DashboardView
        learners={learners}
        progressByLearner={data.progressByLearner}
        upcomingAppointments={data.upcomingAppointments}
        fundingStatusByLearner={data.fundingStatusByLearner}
        fundedCaseCount={data.fundedCaseCount}
        {...rest}
      />
    </div>
  );
}
