import { beforeEach, describe, expect, it } from 'vitest';
import { lessonToText, MAX_LESSON_CHARS } from '@/lib/ai/lesson-text';
import { isOutOfScope } from '@/lib/ai/prefilter';
import { MAX_MESSAGES, WINDOW_MS, allowMessage, resetRateLimitForTests } from '@/lib/ai/rate-limit';
import { summarizeProgress } from '@/lib/ai/progress-tool';
import {
  GENERAL_REFUSAL,
  NOT_FOUND,
  QUIZ_REDIRECT,
  isLessonGrounded,
  splitSource,
  splitTrailer,
  formatReset,
} from '@/lib/ai/protocol';
import type { CourseProgress } from '@/lib/data/progress';
import type { Course, Lesson } from '@/lib/types';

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

describe('isLessonGrounded', () => {
  it('cites only lesson-grounded answers', () => {
    expect(isLessonGrounded('Thinset is a mortar.', false)).toBe(true);
    expect(isLessonGrounded(NOT_FOUND, false)).toBe(false);
    expect(isLessonGrounded(`${QUIZ_REDIRECT} Good luck.`, false)).toBe(false);
    expect(isLessonGrounded(GENERAL_REFUSAL, false)).toBe(false);
    expect(isLessonGrounded('You have done 2 lessons.', true)).toBe(false);
    expect(isLessonGrounded('  ', false)).toBe(false);
  });
});

describe('summarizeProgress', () => {
  const course = {
    id: 'c',
    title: 'Course',
    sections: [
      {
        lessons: [
          { id: 'l1', title: 'One' },
          { id: 'l2', title: 'Two' },
        ],
      },
    ],
  } as unknown as Course;
  it('finds the next incomplete lesson and counts', () => {
    const r = summarizeProgress(course, {
      completedLessonIds: ['l1'],
      timeSpentSeconds: 5400,
    } as unknown as CourseProgress);
    expect(r).toMatchObject({
      lessonsCompleted: 1,
      lessonsTotal: 2,
      quizPassed: false,
      hoursLogged: 1.5,
    });
    expect(r.nextLesson).toEqual({ title: 'Two', href: '/learner/courses/c/learn/l2' });
  });
  it('has no next lesson when all are done', () => {
    const r = summarizeProgress(course, {
      completedLessonIds: ['l1', 'l2'],
      timeSpentSeconds: 0,
    } as unknown as CourseProgress);
    expect(r.nextLesson).toBeNull();
  });
});

describe('splitTrailer / formatReset', () => {
  it('splits text from a complete trailer and tolerates a partial one', () => {
    expect(splitTrailer('hi')).toEqual({ text: 'hi', trailer: null });
    expect(splitTrailer('hi\u001e{"cite":"L"}')).toEqual({ text: 'hi', trailer: { cite: 'L' } });
    expect(splitTrailer('hi\u001e{"ci')).toEqual({ text: 'hi', trailer: null });
  });
  it('formats reset time', () => {
    expect(formatReset(8040)).toBe('2 h 14 min');
    expect(formatReset(30)).toBe('1 min');
  });
});

describe('splitSource', () => {
  it('strips the closing SOURCE line and returns its id', () => {
    expect(splitSource('Answer.\nSOURCE: abc123')).toEqual({ text: 'Answer.', sourceId: 'abc123' });
    expect(splitSource('Answer.\n\nSOURCE: [abc-1]')).toEqual({
      text: 'Answer.',
      sourceId: 'abc-1',
    });
    expect(splitSource('No source here.')).toEqual({ text: 'No source here.', sourceId: null });
  });
});
