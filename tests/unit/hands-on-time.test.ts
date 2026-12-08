import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { recordHandsOnMinutes, recordLessonTime } from '@/lib/actions/progress';
import { getCourseProgress } from '@/lib/data/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourseWithOneLesson, fakeUserId } from '../setup/fixtures';

describe('recordHandsOnMinutes', () => {
  let learnerId: string;

  beforeEach(() => {
    learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
  });

  it('rejects zero, negative, non-integer, and out-of-bound minutes', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    for (const bad of [0, -5, 1.5, 481]) {
      const result = await recordHandsOnMinutes(course.slug, lesson.id, bad);
      expect(result.ok).toBe(false);
    }
  });

  it('increments handsOnSeconds without touching the classroom seconds column', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    await recordLessonTime(course.slug, lesson.id, 90);

    const result = await recordHandsOnMinutes(course.slug, lesson.id, 30);
    expect(result.ok).toBe(true);

    const row = await prisma.lessonTimeSpent.findFirst({ where: { lessonId: lesson.id } });
    expect(row?.seconds).toBe(90);
    expect(row?.handsOnSeconds).toBe(30 * 60);
  });
});

describe('getCourseProgress hands-on/classroom split', () => {
  it('sums each independently at the course level and per lesson', async () => {
    const learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
    const { course, lesson } = await createCourseWithOneLesson();

    await recordLessonTime(course.slug, lesson.id, 60);
    await recordHandsOnMinutes(course.slug, lesson.id, 15);

    const progress = await getCourseProgress(learnerId, course.slug);
    expect(progress?.timeSpentSeconds).toBe(60);
    expect(progress?.handsOnSecondsSpent).toBe(15 * 60);
    expect(progress?.lessonTimeByLessonId[lesson.id]).toEqual({
      classroomSeconds: 60,
      handsOnSeconds: 15 * 60,
    });
  });
});
