import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { recordLessonTime, markLessonComplete, recordHandsOnMinutes } from '@/lib/actions/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, enrollLearner, fakeUserId } from '../setup/fixtures';

/** A course with two sections, section 0 having 90 planned classroom minutes across two lessons,
 * section 1 having a lesson gated behind it. */
async function createTwoSectionCourse() {
  const course = await createCourse({ access: 'OPEN' });
  const section0 = await prisma.section.create({
    data: { courseId: course.id, title: 'Section 0', order: 1 },
  });
  const lesson00 = await prisma.lesson.create({
    data: { sectionId: section0.id, title: 'Lesson 0-0', type: 'TEXT', durationMinutes: 60, order: 1 },
  });
  const lesson01 = await prisma.lesson.create({
    data: { sectionId: section0.id, title: 'Lesson 0-1', type: 'TEXT', durationMinutes: 30, order: 2 },
  });
  const section1 = await prisma.section.create({
    data: { courseId: course.id, title: 'Section 1', order: 2 },
  });
  const lesson10 = await prisma.lesson.create({
    data: { sectionId: section1.id, title: 'Lesson 1-0', type: 'TEXT', durationMinutes: 45, order: 1 },
  });
  return { course, lesson00, lesson01, lesson10 };
}

describe('module-completion gate (server-side)', () => {
  let learnerId: string;

  beforeEach(() => {
    learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
  });

  it("recordLessonTime refuses to write time against a locked section's lesson", async () => {
    const { course, lesson10 } = await createTwoSectionCourse();

    const result = await recordLessonTime(course.slug, lesson10.id, 30);

    expect(result).toEqual({ ok: false, error: expect.stringContaining('Complete') });
  });

  it('gates a self-enrolled (no cohort) learner identically to a cohort learner', async () => {
    const { course, lesson10 } = await createTwoSectionCourse();
    // no CohortMembership row at all for this learner

    const result = await recordLessonTime(course.slug, lesson10.id, 30);

    expect(result).toEqual({ ok: false, error: expect.stringContaining('Complete') });
  });

  it('markLessonComplete and recordHandsOnMinutes are gated the same way', async () => {
    const { course, lesson10 } = await createTwoSectionCourse();

    expect((await markLessonComplete(course.slug, lesson10.id)).ok).toBe(false);
    expect((await recordHandsOnMinutes(course.slug, lesson10.id, 10)).ok).toBe(false);
  });

  it('allows writes once the previous section is fully logged', async () => {
    const { course, lesson00, lesson01, lesson10 } = await createTwoSectionCourse();
    const enrollment = await enrollLearner(learnerId, course.id);
    await prisma.lessonTimeSpent.create({
      data: { enrollmentId: enrollment.id, lessonId: lesson00.id, seconds: 60 * 60 },
    });
    await prisma.lessonTimeSpent.create({
      data: { enrollmentId: enrollment.id, lessonId: lesson01.id, seconds: 30 * 60 },
    });

    const result = await recordLessonTime(course.slug, lesson10.id, 10);
    expect(result.ok).toBe(true);
  });

  it('always allows writes against section 0', async () => {
    const { course, lesson00 } = await createTwoSectionCourse();

    const result = await recordLessonTime(course.slug, lesson00.id, 30);
    expect(result.ok).toBe(true);
  });
});
