import { getCourseSummaries } from '@/lib/data/courses';
import {
  getLearnerProgressMap,
  getCourseUnlocksForLearner,
  type CourseProgress,
} from '@/lib/data/progress';
import { getCredentialsForLearner, type Credential } from '@/lib/data/credentials';
import { getAuthUser } from '@/lib/supabase/server';
import { MyLearningRealtimeView } from './MyLearningRealtimeView';

export default async function MyLearningPage() {
  const user = await getAuthUser();
  const allCourses = await getCourseSummaries();
  const pathway = allCourses
    .filter((c) => c.published)
    .sort((a, b) => a.pathwayOrder - b.pathwayOrder);
  const [progressMap, unlockedCourseSlugs, credentials] = await Promise.all([
    user ? getLearnerProgressMap(user.id) : Promise.resolve<Record<string, CourseProgress>>({}),
    user
      ? getCourseUnlocksForLearner(user.id).then((u) => Object.keys(u))
      : Promise.resolve<string[]>([]),
    user ? getCredentialsForLearner(user.id, allCourses) : Promise.resolve<Credential[]>([]),
  ]);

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
