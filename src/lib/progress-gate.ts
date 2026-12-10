import { isSectionUnlocked, type Course, type LessonTimeByLessonId } from '@/lib/types';

export const SECTION_LOCKED_MESSAGE =
  "Complete the previous module's hours before continuing.";

/** Shared by the server-side action guard (src/lib/actions/progress.ts) and the lesson page
 * route guard, and later by the overview's UI gate -- the module-completion rule lives in one
 * place (CLAUDE.local.md #9). Section index for a lesson is derived from the course structure
 * itself, not stored, so there's nothing to keep in sync. */
export function assertSectionUnlockedForLesson(
  course: Course,
  lessonTimeByLessonId: LessonTimeByLessonId,
  lessonId: string,
  completedLessonIds: readonly string[] = [],
): boolean {
  const sectionIndex = course.sections.findIndex((section) =>
    section.lessons.some((lesson) => lesson.id === lessonId),
  );
  if (sectionIndex === -1) return true; // lesson not found on this course -- not this guard's concern
  return isSectionUnlocked(course, lessonTimeByLessonId, sectionIndex, completedLessonIds);
}
