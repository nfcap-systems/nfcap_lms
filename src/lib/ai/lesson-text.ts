import type { Lesson } from '@/lib/types';

export const MAX_LESSON_CHARS = 30_000;

/** Flattens a lesson's blocks to plain text for the prompt. Images/videos contribute only their caption. */
export function lessonToText(lesson: Lesson): string {
  const lines = [...lesson.blocks]
    .sort((a, b) => a.order - b.order)
    .flatMap((b) => {
      if (b.type === 'bullet-list') return b.items.map((i) => `- ${i}`);
      if (b.type === 'numbered-list') return b.items.map((i, n) => `${n + 1}. ${i}`);
      return b.content.trim() ? [b.content.trim()] : [];
    });
  return `${lesson.title}\n\n${lines.join('\n')}`.slice(0, MAX_LESSON_CHARS);
}
