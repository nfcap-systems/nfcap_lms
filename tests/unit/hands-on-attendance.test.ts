import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { markHandsOnAttendance } from '@/lib/actions/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

/** A course whose one section has one lesson with a FRIDAY HANDS_ON schedule block, plus a
 * second lesson with no hands-on component at all. The cohort's startDate controls whether
 * that Friday has "already happened" for canMarkHandsOnAttendance's gate. */
async function setupCourse(cohortStartDate: Date, learnerId: string) {
  const course = await createCourse();
  const section = await prisma.section.create({
    data: { courseId: course.id, title: 'Week 1', order: 1 },
  });
  // 2nd section: current week clamps to the section count, so week 1 is only "past" with one.
  await prisma.section.create({ data: { courseId: course.id, title: 'Week 2', order: 2 } });
  const lesson = await prisma.lesson.create({
    data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, handsOnMinutes: 60, order: 1 },
  });
  await prisma.lessonScheduleBlock.create({
    data: { lessonId: lesson.id, weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60, order: 1 },
  });
  const lessonWithNoHandsOn = await prisma.lesson.create({
    data: { sectionId: section.id, title: 'L2', type: 'TEXT', durationMinutes: 60, order: 2 },
  });
  const cohort = await prisma.cohort.create({
    data: { name: 'Test Cohort', startDate: cohortStartDate },
  });
  await prisma.cohortMembership.create({ data: { cohortId: cohort.id, learnerId } });
  return { course, lesson, lessonWithNoHandsOn };
}

describe('markHandsOnAttendance', () => {
  it('rejects a non-admin caller', async () => {
    const learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
    const { course, lesson } = await setupCourse(new Date(Date.now() - 14 * 24 * 60 * 60 * 1000), learnerId);

    // requireAdmin throws (access control), per CLAUDE.md's error-handling convention.
    await expect(markHandsOnAttendance(course.slug, learnerId, lesson.id)).rejects.toThrow();
  });

  it("rejects marking before the scheduled weekday has occurred", async () => {
    const learnerId = fakeUserId();
    const adminId = fakeUserId();
    // cohort starts today -- learner is in week 1, and this week's Friday may not have passed yet
    // relative to a future lesson week (use a lesson in week 2 to make this deterministic).
    const course = await createCourse();
    const week1 = await prisma.section.create({ data: { courseId: course.id, title: 'Week 1', order: 1 } });
    const week2 = await prisma.section.create({ data: { courseId: course.id, title: 'Week 2', order: 2 } });
    await prisma.lesson.create({
      data: { sectionId: week1.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: week2.id, title: 'L2', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60, order: 1 },
    });
    const cohort = await prisma.cohort.create({ data: { name: 'Test Cohort', startDate: new Date() } });
    await prisma.cohortMembership.create({ data: { cohortId: cohort.id, learnerId } });

    mockAuthUser('ADMIN', adminId);
    const result = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(result.ok).toBe(false);
  });

  it('rejects a lesson with no hands-on component', async () => {
    const learnerId = fakeUserId();
    const adminId = fakeUserId();
    const { course, lessonWithNoHandsOn } = await setupCourse(
      new Date(Date.now() - 14 * 24 * 60 * 60 * 1000),
      learnerId,
    );

    mockAuthUser('ADMIN', adminId);
    const result = await markHandsOnAttendance(course.slug, learnerId, lessonWithNoHandsOn.id);
    expect(result.ok).toBe(false);
  });

  it('credits the full lesson.handsOnMinutes and stamps the admin/time, once eligible', async () => {
    const learnerId = fakeUserId();
    const adminId = fakeUserId();
    const { course, lesson } = await setupCourse(new Date(Date.now() - 14 * 24 * 60 * 60 * 1000), learnerId);

    mockAuthUser('ADMIN', adminId);
    const result = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(result.ok).toBe(true);

    const row = await prisma.lessonTimeSpent.findFirst({ where: { lessonId: lesson.id } });
    expect(row?.handsOnSeconds).toBe(60 * 60);
    expect(row?.handsOnMarkedByAdminId).toBe(adminId);
    expect(row?.handsOnMarkedAt).not.toBeNull();
  });

  it('re-marking upserts rather than duplicating or erroring', async () => {
    const learnerId = fakeUserId();
    const adminId = fakeUserId();
    const { course, lesson } = await setupCourse(new Date(Date.now() - 14 * 24 * 60 * 60 * 1000), learnerId);

    mockAuthUser('ADMIN', adminId);
    await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    const second = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(second.ok).toBe(true);

    const count = await prisma.lessonTimeSpent.count({ where: { lessonId: lesson.id } });
    expect(count).toBe(1);
  });
});
