import { assertSectionUnlockedForLesson } from '@/lib/progress-gate';
import type { CourseProgress } from '@/lib/data/progress';
import type { Course } from '@/lib/types';
import { lessonToText } from './lesson-text';

// shortcut: whole-catalog-in-the-prompt — fine while content is small; once enrolled material
// outgrows this cap, lessons past it are silently dropped. Move to retrieval (pgvector) then.
export const MAX_MATERIAL_CHARS = 60_000;

export type MaterialItem = { course: Course; progress: CourseProgress };
export type LessonRef = { title: string; href: string };

/** Lesson text the learner may see across their courses, with a lookup for citations. Applies the
 * same rules as the lesson page — enrolled, restricted courses unlocked, module gate open — so a
 * locked lesson's text never reaches the prompt (CLAUDE.local.md #9). */
export function buildMaterial(items: MaterialItem[], unlocks: Record<string, unknown>) {
  const lessons = new Map<string, LessonRef>();
  const parts: string[] = [];
  let used = 0;
  outer: for (const { course, progress } of items) {
    if (!progress.enrolled) continue;
    if (course.access === 'restricted' && !unlocks[course.id]) continue;
    for (const section of course.sections) {
      for (const lesson of section.lessons) {
        const open = assertSectionUnlockedForLesson(
          course,
          progress.lessonTimeByLessonId,
          lesson.id,
          progress.completedLessonIds,
        );
        if (!open) continue;
        const block = `## [${lesson.id}] ${course.title} › ${section.title}\n${lessonToText(lesson)}`;
        if (used + block.length > MAX_MATERIAL_CHARS) break outer;
        used += block.length;
        parts.push(block);
        lessons.set(lesson.id, {
          title: lesson.title,
          href: `/learner/courses/${course.id}/learn/${lesson.id}`,
        });
      }
    }
  }
  return { text: parts.join('\n\n'), lessons };
}
