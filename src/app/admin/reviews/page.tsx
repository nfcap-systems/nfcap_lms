import { connection } from 'next/server';
import { requireAdmin } from '@/lib/actions/guard';
import { getAllCourses } from '@/lib/data/courses';
import { getLearnerRoster } from '@/lib/data/learners';
import { getProgressByLearner } from '@/lib/data/progress';
import { ReviewQueueRealtimeView } from './ReviewQueueRealtimeView';

export default async function AdminReviewQueuePage() {
  // Learner roster comes from Supabase Auth directly (src/lib/data/learners.ts) — same dynamic
  // requirement as /admin and /admin/learners (see those pages' comments).
  await connection();
  const admin = await requireAdmin();
  const [courses, learners] = await Promise.all([getAllCourses(), getLearnerRoster()]);
  const progressByLearner = await getProgressByLearner(learners.map((l) => l.id));

  return (
    <ReviewQueueRealtimeView
      userId={admin.id}
      learners={learners}
      courses={courses}
      progressByLearner={progressByLearner}
    />
  );
}
