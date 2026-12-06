import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { ReviewQueueRow } from '@/app/admin/reviews/ReviewQueueView';

/** Pure row-building logic for `/admin/reviews` — extracted so the realtime wrapper
 * (`ReviewQueueRealtimeView`) can rebuild the same rows from a live-refetched
 * `progressByLearner` without duplicating this loop. */
export function buildReviewQueue(
  learners: LearnerRecord[],
  courses: AdminCourse[],
  progressByLearner: Record<string, Record<string, CourseProgress>>,
): { pending: ReviewQueueRow[]; approvedToday: number; rejectedToday: number } {
  const pending: ReviewQueueRow[] = [];
  let approvedToday = 0;
  let rejectedToday = 0;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  for (const learner of learners) {
    const progress = progressByLearner[learner.id] ?? {};
    for (const course of courses) {
      const evidence = progress[course.id]?.evidence;
      if (!evidence) continue;

      if (evidence.status === 'pending') {
        pending.push({
          evidenceId: evidence.id,
          learnerId: learner.id,
          learnerName: learner.name,
          courseId: course.id,
          courseTitle: course.title,
          submittedAt: evidence.submittedAt,
          hasFile: evidence.hasFile,
          fileCount: evidence.fileCount,
        });
      } else if (evidence.statusUpdatedAt && new Date(evidence.statusUpdatedAt) >= todayStart) {
        if (evidence.status === 'approved') approvedToday += 1;
        else if (evidence.status === 'rejected') rejectedToday += 1;
      }
    }
  }

  pending.sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());

  return { pending, approvedToday, rejectedToday };
}
