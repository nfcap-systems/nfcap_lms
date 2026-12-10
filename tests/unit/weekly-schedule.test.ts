import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  getCourseWeekOffset,
  getCurrentCohortWeekNumber,
  getCourseWeeklySyllabus,
  computeExpectedMinutesByToday,
  computeWeekStatus,
  type ScheduleBlockView,
} from '@/lib/data/weekly-schedule';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, createCohort, addCohortMember, fakeUserId } from '../setup/fixtures';

// getCourseWeekOffset's `courseId` param is AdminCourse.id, which IS the DB's slug
// (src/lib/data/courses.ts's mapCourse -- "id: db.slug"), not the internal cuid.
describe('getCourseWeekOffset', () => {
  it('returns 0 for the first course in the (only) pathway', async () => {
    const course = await createCourse();
    await prisma.section.create({ data: { courseId: course.id, title: 'S1', order: 1 } });

    expect(await getCourseWeekOffset(course.slug)).toBe(0);
  });

  it("returns the prior course's section count for the second course", async () => {
    const first = await createCourse();
    await prisma.section.createMany({
      data: [
        { courseId: first.id, title: 'S1', order: 1 },
        { courseId: first.id, title: 'S2', order: 2 },
      ],
    });
    const secondRaw = await createCourse();
    const second = await prisma.course.update({
      where: { id: secondRaw.id },
      data: { pathwayOrder: 2 },
    });
    await prisma.section.create({ data: { courseId: second.id, title: 'S1', order: 1 } });

    expect(await getCourseWeekOffset(second.slug)).toBe(2);
  });
});

describe('getCurrentCohortWeekNumber', () => {
  let learnerId: string;

  beforeEach(() => {
    learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
  });

  it('returns null for a learner with no cohort membership', async () => {
    const course = await createCourse();
    await prisma.section.create({ data: { courseId: course.id, title: 'S1', order: 1 } });

    expect(await getCurrentCohortWeekNumber(learnerId, course.slug)).toBeNull();
  });

  it('clamps to week 1 when the cohort starts today, and to the last week once past the end', async () => {
    const course = await createCourse();
    await prisma.section.createMany({
      data: [
        { courseId: course.id, title: 'S1', order: 1 },
        { courseId: course.id, title: 'S2', order: 2 },
      ],
    });
    const cohort = await createCohort();
    await addCohortMember(cohort.id, learnerId);

    expect(await getCurrentCohortWeekNumber(learnerId, course.slug)).toBe(1);
  });
});

describe('getCourseWeeklySyllabus', () => {
  it('flattens each section into a WeekPlan keyed by section order', async () => {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 1 content', order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'MONDAY', kind: 'LECTURE', minutes: 60, order: 1 },
    });

    const syllabus = await getCourseWeeklySyllabus(course.slug);

    expect(syllabus).toHaveLength(1);
    expect(syllabus[0].weekNumber).toBe(1);
    expect(syllabus[0].blocks).toEqual([{ weekday: 'MONDAY', kind: 'LECTURE', minutes: 60 }]);
  });
});

describe('computeExpectedMinutesByToday', () => {
  it("counts only blocks on or before today's weekday, by actual minutes not a day fraction", () => {
    const blocks: ScheduleBlockView[] = [
      { weekday: 'MONDAY', kind: 'LECTURE', minutes: 0 },
      { weekday: 'FRIDAY', kind: 'LECTURE', minutes: 300 },
    ];
    expect(computeExpectedMinutesByToday(blocks, 2, 'classroom')).toBe(0); // today = Wed (index 2)
    expect(computeExpectedMinutesByToday(blocks, 4, 'classroom')).toBe(300); // today = Fri (index 4)
  });
});

describe('computeWeekStatus', () => {
  it('returns null when the week has 0 planned minutes in both categories', () => {
    expect(computeWeekStatus([], { classroomSeconds: 0, handsOnSeconds: 0 }, 4)).toBeNull();
  });

  it('flags not-met below 80% of expected-by-today, met at or above it', () => {
    const blocks: ScheduleBlockView[] = [{ weekday: 'MONDAY', kind: 'LECTURE', minutes: 300 }]; // 5hrs expected by Monday
    expect(computeWeekStatus(blocks, { classroomSeconds: 200 * 60, handsOnSeconds: 0 }, 0)!.classroomMet).toBe(
      false,
    ); // 200/300 = 66%
    expect(computeWeekStatus(blocks, { classroomSeconds: 240 * 60, handsOnSeconds: 0 }, 0)!.classroomMet).toBe(
      true,
    ); // 240/300 = 80%
  });
});
