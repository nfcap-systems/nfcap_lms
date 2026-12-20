import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LessonPlayerView } from '@/components/learner/LessonPlayerView';
import { RestrictedCourseNotice } from '@/components/learner/RestrictedCourseNotice';
import { getCourseBySlug } from '@/lib/data/courses';
import { getCourseProgress, getCourseUnlocksForLearner } from '@/lib/data/progress';
import { getAuthUser, getRole } from '@/lib/supabase/server';
import { assertSectionUnlockedForLesson, SECTION_LOCKED_MESSAGE } from '@/lib/progress-gate';

export default async function LessonPlayerPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
}) {
  const { courseId, lessonId } = await params;
  const [course, user] = await Promise.all([getCourseBySlug(courseId), getAuthUser()]);
  if (!course || !user) notFound();

  const [progress, unlocks] = await Promise.all([
    getCourseProgress(user.id, courseId),
    getCourseUnlocksForLearner(user.id),
  ]);

  // Same access rule as `getOrCreateEnrollment` (src/lib/actions/progress.ts), checked here too —
  // not just `enrolled` — because a stale Enrollment row predating this restriction (or from an
  // admin demo flow) would otherwise let a learner into the player only to have
  // `markLessonComplete` throw on every attempt.
  if (course.access === 'restricted' && !unlocks[courseId]) {
    return <RestrictedCourseNotice courseTitle={course.title} />;
  }

  if (!progress?.enrolled) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-[var(--ink-muted)]">You&apos;re not enrolled in this course.</p>
        <Link prefetch={false}
          href={`/learner/courses/${courseId}`}
          className="text-sm font-medium text-[var(--nfcap-accent)] hover:underline"
        >
          Back to {course.title}
        </Link>
      </div>
    );
  }

  // Module-completion gate (CLAUDE.local.md #9 -- one rule, checked everywhere it's reachable,
  // not just in CourseOverviewView's UI). A direct URL to a locked lesson lands here, not just a
  // disabled card someone could otherwise bypass.
  if (
    !assertSectionUnlockedForLesson(
      course,
      progress.lessonTimeByLessonId,
      lessonId,
      progress.completedLessonIds,
    )
  ) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-[var(--ink-muted)]">{SECTION_LOCKED_MESSAGE}</p>
        <Link prefetch={false}
          href={`/learner/courses/${courseId}`}
          className="text-sm font-medium text-[var(--nfcap-accent)] hover:underline"
        >
          Back to {course.title}
        </Link>
      </div>
    );
  }

  return (
    <LessonPlayerView
      course={course}
      lessonId={lessonId}
      completedLessonIds={progress.completedLessonIds}
      quizPassed={progress.quizAttempt?.passed ?? false}
      courseTimeSpentSeconds={progress.timeSpentSeconds}
      lessonTimeSpent={progress.lessonTimeByLessonId[lessonId]}
      isStaff={['ADMIN', 'WIOA_COORDINATOR'].includes(getRole(user) ?? '')}
    />
  );
}
