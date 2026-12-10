import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { recordLessonTime } from '@/lib/actions/progress';
import { getCourseProgress } from '@/lib/data/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourseWithOneLesson, enrollLearner, fakeUserId } from '../setup/fixtures';

describe('getCourseProgress hands-on/classroom split', () => {
  it('sums each independently at the course level and per lesson', async () => {
    const learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
    const { course, lesson } = await createCourseWithOneLesson();

    await recordLessonTime(course.slug, lesson.id, 60);
    const enrollment = await enrollLearner(learnerId, course.id);
    // Hands-on attendance is Admin-marked only (markHandsOnAttendance) -- seed the resulting
    // row directly rather than calling an action with its own eligibility gating.
    await prisma.lessonTimeSpent.update({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: lesson.id } },
      data: { handsOnSeconds: 15 * 60 },
    });

    const progress = await getCourseProgress(learnerId, course.slug);
    expect(progress?.timeSpentSeconds).toBe(60);
    expect(progress?.handsOnSecondsSpent).toBe(15 * 60);
    expect(progress?.lessonTimeByLessonId[lesson.id]).toEqual({
      classroomSeconds: 60,
      handsOnSeconds: 15 * 60,
    });
  });
});
