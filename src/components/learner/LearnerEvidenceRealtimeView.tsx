'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { EvidenceView } from './EvidenceView';
import { useEvidenceRealtime } from '@/lib/realtime/useEvidenceRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchEvidenceDataForLearner } from '@/lib/actions/progress';
import type { EvidenceSubmission } from '@/lib/data/progress';
import type { CriterionVerdict } from '@/lib/data/criterionReview';
import type { ResubmissionContext } from '@/lib/data/criterionAttempts';
import type { AssessmentCriterion, Course } from '@/lib/types';

interface LearnerEvidenceRealtimeViewProps {
  userId: string;
  courseSlug: string;
  course: Course;
  initialEvidence: EvidenceSubmission | undefined;
  criteria?: AssessmentCriterion[];
  initialCriterionVerdicts: CriterionVerdict[] | undefined;
  initialResubmission: ResubmissionContext | undefined;
}

/**
 * Real-time wrapper for `/learner/courses/[courseId]/evidence` (Phase 3 rollout, fourth slice —
 * `docs/plans/realtime-sync-architecture-kickoff.md`). Deliberately does **not** modify
 * `EvidenceView` itself — `course`/`criteria` pass straight through from the server render
 * unchanged (both static per course, not part of this view's Event Ownership Matrix row); only
 * `evidence`/`criterionVerdicts`/`resubmission` come from a TanStack Query cache (seeded from the
 * server-rendered initial values) that a matching Broadcast event invalidates.
 */
export function LearnerEvidenceRealtimeView(props: LearnerEvidenceRealtimeViewProps) {
  return (
    <QueryProvider>
      <LearnerEvidenceRealtimeViewInner {...props} />
    </QueryProvider>
  );
}

function LearnerEvidenceRealtimeViewInner({
  userId,
  courseSlug,
  course,
  initialEvidence,
  criteria,
  initialCriterionVerdicts,
  initialResubmission,
}: LearnerEvidenceRealtimeViewProps) {
  const queryClient = useQueryClient();

  const { data, isError, error } = useQuery({
    queryKey: ['evidenceData', userId, courseSlug],
    queryFn: () => fetchEvidenceDataForLearner(courseSlug),
    initialData: {
      evidence: initialEvidence,
      criterionVerdicts: initialCriterionVerdicts,
      resubmission: initialResubmission,
    },
  });

  // Same gap as every other real-time wrapper's own re-sync effect: this page's existing action
  // handlers (submitEvidence) call `router.refresh()`, which re-renders this component's
  // server-rendered ancestor with fresh `initial*` props, but `useQuery`'s `initialData` is only
  // consulted when the cache is empty — so a plain `router.refresh()` alone would never reach this
  // already-mounted query's cache without this.
  useEffect(() => {
    queryClient.setQueryData(['evidenceData', userId, courseSlug], {
      evidence: initialEvidence,
      criterionVerdicts: initialCriterionVerdicts,
      resubmission: initialResubmission,
    });
  }, [
    queryClient,
    userId,
    courseSlug,
    initialEvidence,
    initialCriterionVerdicts,
    initialResubmission,
  ]);

  const connectionStatus = useEvidenceRealtime(userId, courseSlug);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your evidence status."
      />
      <EvidenceView
        course={course}
        evidence={data.evidence}
        criteria={criteria}
        criterionVerdicts={data.criterionVerdicts}
        resubmission={data.resubmission}
      />
    </div>
  );
}
