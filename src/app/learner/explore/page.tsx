import { getCourseSummaries } from '@/lib/data/courses';
import {
  getLearnerProgressMap,
  getCourseUnlocksForLearner,
  type CourseProgress,
  type CourseUnlockRecord,
} from '@/lib/data/progress';
import { getAuthUser } from '@/lib/supabase/server';
import { ExploreRealtimeView } from './ExploreRealtimeView';

export default async function ExplorePage() {
  const user = await getAuthUser();
  const [courses, progressMap, unlocks] = await Promise.all([
    getCourseSummaries(),
    user ? getLearnerProgressMap(user.id) : Promise.resolve<Record<string, CourseProgress>>({}),
    user
      ? getCourseUnlocksForLearner(user.id)
      : Promise.resolve<Record<string, CourseUnlockRecord>>({}),
  ]);
  const sorted = courses.filter((c) => c.published).sort((a, b) => a.pathwayOrder - b.pathwayOrder);

  return (
    <ExploreRealtimeView
      userId={user?.id ?? null}
      courses={sorted}
      progressMap={progressMap}
      unlocks={unlocks}
    />
  );
}
