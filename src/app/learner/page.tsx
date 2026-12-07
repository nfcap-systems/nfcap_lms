import { getAllCourses, getPublishedCourses } from '@/lib/data/courses';
import { getLearnerProgressMap, getCourseUnlocksForLearner } from '@/lib/data/progress';
import { getCredentialsForLearner } from '@/lib/data/credentials';
import { getActiveAnnouncementsForViewer } from '@/lib/data/announcements';
import { getCohortDeadlinesForLearner } from '@/lib/data/cohorts';
import { getAuthUser, getRole } from '@/lib/supabase/server';
import { fetchWioaHomeData, type WioaHomeData } from './wioa-home-data';
import { LearnerHomeRealtimeView } from './LearnerHomeRealtimeView';

export default async function LearnerHomePage() {
  const user = await getAuthUser();
  const name = typeof user?.user_metadata?.name === 'string' ? user.user_metadata.name : undefined;
  const firstName = name?.split(' ')[0] ?? 'there';

  // Discovery (the pathway shelf) only shows published courses; enrollment/continuation logic
  // uses the full set so a learner already enrolled never loses access if Admin unpublishes it.
  const [allCourses, published] = await Promise.all([getAllCourses(), getPublishedCourses()]);
  const pathway = [...published].sort((a, b) => a.pathwayOrder - b.pathwayOrder);

  // None of these five depend on each other (only on `user`/`allCourses`, already resolved
  // above), so they run as one batch instead of serially. Unlike the WIOA queries below, none of
  // these go through src/lib/db/rls.ts's withRlsContext, so there's no per-query RLS-connection
  // cost to hide behind Suspense — the page can simply await them.
  const [progressMap, courseUnlocks, credentials, announcements, cohortDeadlines] = user
    ? await Promise.all([
        getLearnerProgressMap(user.id),
        getCourseUnlocksForLearner(user.id),
        getCredentialsForLearner(user.id, allCourses),
        getActiveAnnouncementsForViewer(user.id, 'learner'),
        getCohortDeadlinesForLearner(user.id),
      ])
    : [{}, {}, [], [], []];
  const unlockedCourseSlugs = Object.keys(courseUnlocks);

  // Deliberately NOT awaited. getWioaCasesForLearner/getLearnerProfile/getWioaCourseFundingForLearner
  // (bundled in fetchWioaHomeData, src/app/learner/wioa-home-data.ts) each open their own RLS
  // transaction via withRlsContext, documented there as paying ~1.7-2s of baseline connection
  // latency in this environment — previously that cost blocked the entire page. Passing the raw
  // promise down lets HomeView's WioaHomeBanners/WioaStatusPanel
  // (src/app/learner/WioaHomeSlots.tsx) suspend on it independently via React's use(), so the fast
  // course/progress data above paints immediately instead of waiting on it.
  const wioaDataPromise: Promise<WioaHomeData | null> = user
    ? fetchWioaHomeData({ userId: user.id, role: getRole(user) ?? 'LEARNER' }, allCourses)
    : Promise.resolve(null);

  return (
    <LearnerHomeRealtimeView
      userId={user?.id ?? null}
      allCourses={allCourses}
      pathway={pathway}
      progressMap={progressMap}
      unlockedCourseSlugs={unlockedCourseSlugs}
      credentials={credentials}
      wioaDataPromise={wioaDataPromise}
      announcements={announcements}
      cohortDeadlines={cohortDeadlines}
      firstName={firstName}
    />
  );
}
