'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { FundingView } from '@/app/learner/funding/FundingView';
import { useWioaFundingRealtime } from '@/lib/realtime/useWioaFundingRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchWioaFundingDataForLearner } from '@/lib/actions/wioa';
import type {
  LearnerProfile,
  WioaCommunicationRecord,
  WioaCaseRecord,
  WioaCourseFundingRecord,
  WioaBoardDocumentRequirement,
} from '@/lib/data/wioa';
import type { WioaEmailTemplateRecord } from '@/lib/data/wioa-email-template';
import type { MatchedOffice } from '@/lib/wioa/matching';

interface LearnerFundingRealtimeViewProps {
  userId: string;
  initialCases: WioaCaseRecord[];
  initialFundingRequests: WioaCourseFundingRecord[];
  initialCommunications: WioaCommunicationRecord[];
  profile: LearnerProfile | null;
  match: MatchedOffice | null;
  restrictedCourses: { id: string; title: string }[];
  learnerName: string;
  learnerEmail: string;
  emailTemplate: WioaEmailTemplateRecord;
  preCaseRequirements: WioaBoardDocumentRequirement[];
}

/**
 * Real-time wrapper for `/learner/funding` (Phase 3 rollout, third slice after the Coordinator
 * pilot and the Partner slice — `docs/plans/realtime-sync-architecture-kickoff.md`). Deliberately
 * does **not** modify `FundingView` itself — every prop besides `cases`/`fundingRequests` passes
 * straight through from the server render unchanged; only those two arrays come from a
 * TanStack Query cache (seeded from the server-rendered initial values, same Decision 3 pattern
 * as the Coordinator/Partner wrappers) that a matching Broadcast event invalidates.
 *
 * `WioaCommunication` (the Outreach log) joined this query in Batch 2 (2026-12-04) — see
 * `useWioaFundingRealtime`'s own comment. `profile`, `match`, `restrictedCourses`, and
 * `emailTemplate` stay static for this render, not live-updated resources.
 */
export function LearnerFundingRealtimeView(props: LearnerFundingRealtimeViewProps) {
  return (
    <QueryProvider>
      <LearnerFundingRealtimeViewInner {...props} />
    </QueryProvider>
  );
}

function LearnerFundingRealtimeViewInner({
  userId,
  initialCases,
  initialFundingRequests,
  initialCommunications,
  profile,
  match,
  restrictedCourses,
  learnerName,
  learnerEmail,
  emailTemplate,
  preCaseRequirements,
}: LearnerFundingRealtimeViewProps) {
  const queryClient = useQueryClient();

  const { data, isError, error } = useQuery({
    queryKey: ['wioaFundingData', userId],
    queryFn: fetchWioaFundingDataForLearner,
    initialData: {
      cases: initialCases,
      fundingRequests: initialFundingRequests,
      communications: initialCommunications,
    },
  });

  // Same gap as the Coordinator/Partner wrappers' own re-sync effect: FundingView's existing
  // action handlers (document upload/delete, course-funding request) call `router.refresh()`,
  // which re-renders this component's server-rendered ancestor with fresh `initialCases`/
  // `initialFundingRequests`/`initialCommunications` props, but `useQuery`'s `initialData` is
  // only consulted when the cache is empty — so a plain `router.refresh()` alone would never
  // reach this already-mounted query's cache without this.
  useEffect(() => {
    queryClient.setQueryData(['wioaFundingData', userId], {
      cases: initialCases,
      fundingRequests: initialFundingRequests,
      communications: initialCommunications,
    });
  }, [queryClient, userId, initialCases, initialFundingRequests, initialCommunications]);

  const masterCaseId = data.cases[0]?.id ?? null;
  const connectionStatus = useWioaFundingRealtime(userId, masterCaseId);

  return (
    <div>
      <RealtimeStatusBanner
        connectionStatus={connectionStatus}
        isError={isError}
        error={error}
        fallbackMessage="Could not refresh your funding status."
      />
      <FundingView
        profile={profile}
        match={match}
        restrictedCourses={restrictedCourses}
        communications={data.communications}
        cases={data.cases}
        fundingRequests={data.fundingRequests}
        learnerName={learnerName}
        learnerEmail={learnerEmail}
        emailTemplate={emailTemplate}
        preCaseRequirements={preCaseRequirements}
      />
    </div>
  );
}
