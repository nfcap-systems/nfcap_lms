import type { ContentBlockType, LessonType } from '@/lib/types';

/** A lesson's type is what its first block is; there is no type dropdown
 * (docs/superpowers/specs/2026-12-16-course-editor-design.md, goal 7). */
export function deriveLessonType(
  current: LessonType,
  blocks: { type: ContentBlockType }[],
): LessonType {
  if (current === 'resource') return 'resource';
  const first = blocks[0]?.type;
  return first === 'video' || first === 'image' ? first : 'text';
}
