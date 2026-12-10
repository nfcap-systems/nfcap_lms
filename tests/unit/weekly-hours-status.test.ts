import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { runWeeklyHoursStatusSweep } from '@/lib/actions/weekly-hours-status';
import { createCourse, createCohort, addCohortMember, enrollLearner, fakeUserId } from '../setup/fixtures';

/** Needs the local Docker Postgres (CLAUDE.md's testing conventions) -- confirmed via CI, not
 * runnable in this sandbox (no local Docker). */
describe('runWeeklyHoursStatusSweep', () => {
  it("upserts a CourseWeekStatus row for a cohort-enrolled learner's current week, skips self-enrolled learners entirely", async () => {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 1', order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'MONDAY', kind: 'LECTURE', minutes: 60, order: 1 },
    });

    const cohortLearnerId = fakeUserId();
    const selfEnrolledLearnerId = fakeUserId();
    const cohort = await createCohort({ name: `Cohort ${Date.now()}` });
    // started well in the past so week 1 is still the current (clamped) week
    await prisma.cohort.update({ where: { id: cohort.id }, data: { startDate: new Date() } });
    await addCohortMember(cohort.id, cohortLearnerId);

    await enrollLearner(cohortLearnerId, course.id);
    await enrollLearner(selfEnrolledLearnerId, course.id);

    const result = await runWeeklyHoursStatusSweep();

    const rows = await prisma.courseWeekStatus.findMany();
    expect(rows).toHaveLength(1); // only the cohort learner got a row
    expect(result.written).toBe(1);
  });
});
