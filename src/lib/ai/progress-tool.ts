import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import type { CourseProgress } from '@/lib/data/progress';
import type { Course } from '@/lib/types';

/** Computed facts only — the model gets no ids it could pass back, and no other learner's data. */
export function summarizeProgress(course: Course, progress: CourseProgress) {
  const lessons = course.sections.flatMap((s) => s.lessons);
  const done = new Set(progress.completedLessonIds);
  const next = lessons.find((l) => !done.has(l.id));
  return {
    course: course.title,
    lessonsCompleted: lessons.filter((l) => done.has(l.id)).length,
    lessonsTotal: lessons.length,
    nextLesson: next
      ? { title: next.title, href: `/learner/courses/${course.id}/learn/${next.id}` }
      : null,
    quizPassed: progress.quizAttempt?.passed ?? false,
    hoursLogged: Math.round((progress.timeSpentSeconds / 3600) * 10) / 10,
  };
}

/** Built per request so it closes over the signed-in learner's own, already-authorised progress:
 * one course inside a lesson, every enrolled course from the header panel. */
export function makeProgressTool(items: { course: Course; progress: CourseProgress }[]) {
  return createTool({
    id: 'getMyProgress',
    description:
      "The signed-in learner's own progress per course: lessons completed, the next lesson to do, quiz status, hours logged.",
    inputSchema: z.object({}),
    execute: async () => ({ courses: items.map((i) => summarizeProgress(i.course, i.progress)) }),
  });
}
