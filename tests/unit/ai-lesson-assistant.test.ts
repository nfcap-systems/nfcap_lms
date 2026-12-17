import { beforeEach, describe, expect, it } from 'vitest';
import { lessonToText, MAX_LESSON_CHARS } from '@/lib/ai/lesson-text';
import { isOutOfScope } from '@/lib/ai/prefilter';
import { MAX_MESSAGES, WINDOW_MS, allowMessage, resetRateLimitForTests } from '@/lib/ai/rate-limit';
import type { Lesson } from '@/lib/types';

describe('isOutOfScope', () => {
  it.each([
    'Am I WIOA eligible?',
    'how do I get my funding approved',
    'what evidence do I upload',
    'when do I get my certificate',
  ])('refuses %s', (q) => expect(isOutOfScope(q)).toBe(true));
  it.each(['What is thinset?', 'Explain the notch trowel size', 'What does the grout step say?'])(
    'allows %s',
    (q) => expect(isOutOfScope(q)).toBe(false),
  );
});

describe('allowMessage', () => {
  beforeEach(resetRateLimitForTests);
  it('blocks after the cap, isolates users, and recovers after the window', () => {
    for (let i = 0; i < MAX_MESSAGES; i++) expect(allowMessage('a', 1000)).toBe(true);
    expect(allowMessage('a', 1000)).toBe(false);
    expect(allowMessage('b', 1000)).toBe(true);
    expect(allowMessage('a', 1000 + WINDOW_MS)).toBe(true);
  });
});

describe('lessonToText', () => {
  const lesson = {
    title: 'Mixing',
    blocks: [
      { id: '2', type: 'bullet-list', content: '', items: ['a', 'b'], order: 2 },
      { id: '1', type: 'text', content: ' Intro ', items: [], order: 1 },
      { id: '3', type: 'image', content: '', items: [], url: 'x', order: 3 },
    ],
  } as unknown as Lesson;
  it('orders blocks, formats lists, skips empty captions', () => {
    expect(lessonToText(lesson)).toBe('Mixing\n\nIntro\n- a\n- b');
  });
  it('caps length', () => {
    const big = {
      title: 't',
      blocks: [
        { id: '1', type: 'text', content: 'x'.repeat(MAX_LESSON_CHARS * 2), items: [], order: 1 },
      ],
    } as unknown as Lesson;
    expect(lessonToText(big).length).toBe(MAX_LESSON_CHARS);
  });
});
