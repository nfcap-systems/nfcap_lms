import { getCourseSummaries } from '@/lib/data/courses';
import {
  getLearnerProgressMap,
  getCourseUnlocksForLearner,
  type CourseProgress,
} from '@/lib/data/progress';
import { getCredentialsForLearner } from '@/lib/data/credentials';
import { getAuthUser } from '@/lib/supabase/server';
import { MyLearningRealtimeView } from './MyLearningRealtimeView';

export default async function MyLearningPage() {
  const user = await getAuthUser();
  const allCourses = await getCourseSummaries();
  const pathway = allCourses
    .filter((c) => c.published)
    .sort((a, b) => a.pathwayOrder - b.pathwayOrder);
  const progressMap = user
    ? await getLearnerProgressMap(user.id)
    : ({} as Record<string, CourseProgress>);
  const unlockedCourseSlugs = user ? Object.keys(await getCourseUnlocksForLearner(user.id)) : [];
  const credentials = user ? await getCredentialsForLearner(user.id, allCourses) : [];

  return (
    <MyLearningRealtimeView
      userId={user?.id ?? null}
      pathway={pathway}
      progressMap={progressMap}
      unlockedCourseSlugs={unlockedCourseSlugs}
      credentials={credentials}
    />
  );
}
