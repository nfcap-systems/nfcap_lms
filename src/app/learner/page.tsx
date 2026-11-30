import { getAllCourses, getPublishedCourses } from '@/lib/data/courses';
import { getLearnerProgressMap, getCourseUnlocksForLearner } from '@/lib/data/progress';
import { getCredentialsForLearner } from '@/lib/data/credentials';
import {
  getWioaCasesForLearner,
  getLearnerProfile,
  getWioaCourseFundingForLearner,
} from '@/lib/data/wioa';
import { getActiveAnnouncementsForViewer } from '@/lib/data/announcements';
import { getCohortDeadlinesForLearner } from '@/lib/data/cohorts';
import { getAuthUser, getRole } from '@/lib/supabase/server';
import { HomeView } from './HomeView';

export default async function LearnerHomePage() {
  const user = await getAuthUser();
  const name = typeof user?.user_metadata?.name === 'string' ? user.user_metadata.name : undefined;
  const firstName = name?.split(' ')[0] ?? 'there';

  // Discovery (the pathway shelf) only shows published courses; enrollment/continuation logic
  // uses the full set so a learner already enrolled never loses access if Admin unpublishes it.
  const [allCourses, published] = await Promise.all([getAllCourses(), getPublishedCourses()]);
  const pathway = [...published].sort((a, b) => a.pathwayOrder - b.pathwayOrder);

  // These five were previously five sequential awaits — none depend on each other (only on
  // `user`/`allCourses`, already resolved above), so running them serially paid every query's
  // full round-trip cost one after another instead of overlapping them. getWioaCasesForLearner in
  // particular opens its own RLS transaction (src/lib/db/rls.ts's withRlsContext), whose comment
  // documents ~1.7-2s baseline connection latency in this environment — batching lets that
  // transaction run concurrently with the others instead of adding its full cost on top.
  const [
    progressMap,
    courseUnlocks,
    credentials,
    wioaCases,
    announcements,
    learnerProfile,
    fundingRequests,
    cohortDeadlines,
  ] = user
    ? await Promise.all([
        getLearnerProgressMap(user.id),
        getCourseUnlocksForLearner(user.id),
        getCredentialsForLearner(user.id, allCourses),
        getWioaCasesForLearner({ userId: user.id, role: getRole(user) ?? 'LEARNER' }, user.id),
        getActiveAnnouncementsForViewer(user.id, 'learner'),
        getLearnerProfile({ userId: user.id, role: getRole(user) ?? 'LEARNER' }, user.id),
        getWioaCourseFundingForLearner(
          { userId: user.id, role: getRole(user) ?? 'LEARNER' },
          user.id,
        ),
        getCohortDeadlinesForLearner(user.id),
      ])
    : [{}, {}, [], [], [], null, [], []];
  const unlockedCourseSlugs = Object.keys(courseUnlocks);
  // "Opted into WIOA at signup but never started" — wioaCases is only ever the one master case
  // (see getWioaCasesForLearner), so an empty array means sendWioaOutreach has never run for them.
  const pursuingWioaNotStarted =
    learnerProfile?.fundingSource === 'WIOA_PENDING' && wioaCases.length === 0;

  // The eligible-learner hero banner (docs/plans/demo-4-eligible-learner-notice-kickoff.md) —
  // mirrors FundingRequestsCard's own "anything left to request" condition
  // (src/app/learner/funding/FundingView.tsx) so Home and the Funding page can't disagree about
  // whether the learner still has an action here.
  const latestWioaCase = wioaCases[0] ?? null;
  const requestedCourseIds = new Set(fundingRequests.map((f) => f.courseId));
  const hasFundableCourseRemaining = allCourses.some(
    (c) => c.access === 'restricted' && !requestedCourseIds.has(c.id),
  );
  const pursuingWioaEligibleFundingAvailable =
    latestWioaCase?.status === 'WIOA_ELIGIBLE' && hasFundableCourseRemaining;

  return (
    <HomeView
      allCourses={allCourses}
      pathway={pathway}
      progressMap={progressMap}
      unlockedCourseSlugs={unlockedCourseSlugs}
      credentials={credentials}
      wioaCases={wioaCases}
      announcements={announcements}
      cohortDeadlines={cohortDeadlines}
      firstName={firstName}
      pursuingWioaNotStarted={pursuingWioaNotStarted}
      pursuingWioaEligibleFundingAvailable={pursuingWioaEligibleFundingAvailable}
    />
  );
}
