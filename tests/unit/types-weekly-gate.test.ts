import { describe, it, expect } from 'vitest';
import {
  sectionDurationMinutes,
  sectionHandsOnMinutes,
  isSectionUnlocked,
  sectionUnlockProgress,
  type Course,
} from '@/lib/types';

function lesson(id: string, durationMinutes: number, handsOnMinutes = 0) {
  return { id, title: id, type: 'text' as const, durationMinutes, handsOnMinutes, blocks: [], files: [] };
}

const course: Course = {
  id: 'course-1',
  title: 'Course',
  description: '',
  category: '',
  access: 'open',
  pathwayOrder: 0,
  assessment: { id: 'a', passThreshold: 0.8, maxAttempts: null, questions: [] },
  evidencePrompt: '',
  sections: [
    {
      id: 'section-0',
      title: 'Section 0',
      lessons: [lesson('lesson-0-0', 60, 0), lesson('lesson-0-1', 30, 0)],
    },
    {
      id: 'section-1',
      title: 'Section 1',
      lessons: [lesson('lesson-1-0', 45, 20)],
    },
  ],
};

const courseWithEmptySection: Course = {
  ...course,
  sections: [
    { id: 'section-0', title: 'Section 0', lessons: [lesson('lesson-e-0', 0, 0)] },
    course.sections[1],
  ],
};

describe('sectionDurationMinutes / sectionHandsOnMinutes', () => {
  it('sums the section\'s own lessons only', () => {
    expect(sectionDurationMinutes(course.sections[0])).toBe(90);
    expect(sectionHandsOnMinutes(course.sections[1])).toBe(20);
  });
});

describe('isSectionUnlocked', () => {
  it('section 0 is always unlocked with no time logged', () => {
    expect(isSectionUnlocked(course, {}, 0)).toBe(true);
  });

  it('section 1 stays locked when section 0 hours are not fully logged', () => {
    const times = { 'lesson-0-0': { classroomSeconds: 60 * 60, handsOnSeconds: 0 } }; // only 60 of 90 min
    expect(isSectionUnlocked(course, times, 1)).toBe(false);
  });

  it('section 1 unlocks once section 0 classroom AND handsOn both meet planned minutes', () => {
    const times = {
      'lesson-0-0': { classroomSeconds: 60 * 60, handsOnSeconds: 0 },
      'lesson-0-1': { classroomSeconds: 30 * 60, handsOnSeconds: 0 },
    }; // exactly 90 of 90 min, 0 of 0 handsOn
    expect(isSectionUnlocked(course, times, 1)).toBe(true);
  });

  it('a section with 0 planned minutes never blocks the next section', () => {
    expect(isSectionUnlocked(courseWithEmptySection, {}, 1)).toBe(true);
  });

  it('(D-18) a section already marked complete unlocks the next one even with zero logged time', () => {
    // The exact demo-learner shape found 2026-12-10: 100%-complete/certified, but completion
    // predates LessonTimeSpent, so no actual-time rows exist for section 0 at all.
    const completedLessonIds = ['lesson-0-0', 'lesson-0-1'];
    expect(isSectionUnlocked(course, {}, 1, completedLessonIds)).toBe(true);
  });

  it('(D-18) a partially-complete previous section still falls back to the time check', () => {
    const completedLessonIds = ['lesson-0-0']; // only one of section 0's two lessons
    expect(isSectionUnlocked(course, {}, 1, completedLessonIds)).toBe(false);
  });
});

describe('sectionUnlockProgress', () => {
  it('returns actual and planned minutes for the previous section', () => {
    const times = { 'lesson-0-0': { classroomSeconds: 60 * 60, handsOnSeconds: 0 } };
    const progress = sectionUnlockProgress(course, times, 1);
    expect(progress.classroomPlannedMinutes).toBe(90); // section 0: 60 + 30
    expect(progress.classroomActualSeconds).toBe(60 * 60);
    expect(progress.handsOnPlannedMinutes).toBe(0);
    expect(progress.handsOnActualSeconds).toBe(0);
  });
});
