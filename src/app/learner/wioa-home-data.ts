import {
  getWioaCasesForLearner,
  getLearnerProfile,
  getWioaCourseFundingForLearner,
} from '@/lib/data/wioa';
import type { WioaCaseRecord } from '@/lib/data/wioa';
import type { AdminCourse } from '@/lib/data/courses';
import type { SessionContext } from '@/lib/db/rls';

export type WioaHomeData = {
  latestWioaCase: WioaCaseRecord | null;
  /** Learner opted into WIOA at signup (`fundingSource: 'WIOA_PENDING'`) but `sendWioaOutreach`
   * has never run for them — the hero banner this feeds exists because that state was previously
   * only surfaced by a quiet right-rail card, easy for a first-time, non-technical applicant to
   * miss. */
  pursuingWioaNotStarted: boolean;
  /** Master case is `WIOA_ELIGIBLE` and at least one restricted course still has no funding
   * request on file — same "easy to miss" reasoning as `pursuingWioaNotStarted` above, applied to
   * the state the right-rail card alone already failed to surface clearly at the 2026-11-27 demo
   * (docs/plans/demo-4-eligible-learner-notice-kickoff.md). */
  pursuingWioaEligibleFundingAvailable: boolean;
};

/** The three WIOA-RLS-gated queries Home needs, bundled into one request and resolved behind a
 * single unresolved Promise — `src/app/learner/page.tsx` passes this down to `HomeView` WITHOUT
 * awaiting it, so the fast course/progress data can paint immediately while
 * `WioaHomeBanners`/`WioaStatusPanel` (`src/app/learner/WioaHomeSlots.tsx`) suspend on it
 * independently via React's `use()`. Each of the three queries goes through
 * `src/lib/db/rls.ts`'s `withRlsContext`, documented there as paying ~1.7-2s of baseline
 * connection latency in this environment — bundling them here means that cost is paid once, in
 * parallel, behind one Suspense boundary, instead of blocking the whole page. */
export async function fetchWioaHomeData(
  viewer: SessionContext,
  allCourses: AdminCourse[],
): Promise<WioaHomeData> {
  const [wioaCases, learnerProfile, fundingRequests] = await Promise.all([
    getWioaCasesForLearner(viewer, viewer.userId),
    getLearnerProfile(viewer, viewer.userId),
    getWioaCourseFundingForLearner(viewer, viewer.userId),
  ]);

  const latestWioaCase = wioaCases[0] ?? null;
  const requestedCourseIds = new Set(fundingRequests.map((f) => f.courseId));
  const hasFundableCourseRemaining = allCourses.some(
    (c) => c.access === 'restricted' && !requestedCourseIds.has(c.id),
  );
  const pursuingWioaEligibleFundingAvailable =
    latestWioaCase?.status === 'WIOA_ELIGIBLE' && hasFundableCourseRemaining;
  const pursuingWioaNotStarted =
    learnerProfile?.fundingSource === 'WIOA_PENDING' && wioaCases.length === 0;

  return { latestWioaCase, pursuingWioaNotStarted, pursuingWioaEligibleFundingAvailable };
}
