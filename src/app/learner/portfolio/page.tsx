import { getAllCourses } from '@/lib/data/courses';
import { getCredentialsForLearner, type Credential } from '@/lib/data/credentials';
import { getPortfolioShareToken } from '@/lib/data/learners';
import { getLearnerProgressMap, type CourseProgress } from '@/lib/data/progress';
import { getAuthUser } from '@/lib/supabase/server';
import { PortfolioRealtimeView } from './PortfolioRealtimeView';

export default async function PortfolioPage() {
  const user = await getAuthUser();
  const courses = await getAllCourses();
  const [credentials, progressMap, shareToken] = await Promise.all([
    user ? getCredentialsForLearner(user.id, courses) : Promise.resolve<Credential[]>([]),
    user ? getLearnerProgressMap(user.id) : Promise.resolve<Record<string, CourseProgress>>({}),
    user ? getPortfolioShareToken(user.id) : Promise.resolve<string | null>(null),
  ]);

  return (
    <PortfolioRealtimeView
      userId={user?.id ?? null}
      credentials={credentials}
      progressMap={progressMap}
      shareToken={shareToken}
    />
  );
}
