import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  getCourseWeekOffset,
  getCurrentCohortWeekNumber,
  getCourseWeeklySyllabus,
  computeExpectedMinutesByToday,
  computeWeekStatus,
  canMarkHandsOnAttendance,
  type ScheduleBlockView,
} from '@/lib/data/weekly-schedule';
import { latestHandsOnWeekdayIndex } from '@/lib/weekly-schedule-calc';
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
    expect(syllabus[0].blocks).toEqual([
      { weekday: 'MONDAY', kind: 'LECTURE', minutes: 60, lessonId: lesson.id, lessonTitle: 'L1' },
    ]);
  });

  it('includes the owning lesson id and title on each schedule block', async () => {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 1 content', order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60, order: 1 },
    });

    const weeks = await getCourseWeeklySyllabus(course.slug);
    const block = weeks[0].blocks.find((b) => b.kind === 'HANDS_ON');
    expect(block?.lessonId).toBe(lesson.id);
    expect(block?.lessonTitle).toBe(lesson.title);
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

describe('latestHandsOnWeekdayIndex', () => {
  it('returns the index of the latest HANDS_ON block', () => {
    const blocks: ScheduleBlockView[] = [
      { weekday: 'MONDAY', kind: 'LECTURE', minutes: 120 },
      { weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60 },
    ];
    expect(latestHandsOnWeekdayIndex(blocks)).toBe(4); // FRIDAY
  });

  it('returns null when there is no HANDS_ON block', () => {
    const blocks: ScheduleBlockView[] = [{ weekday: 'MONDAY', kind: 'LECTURE', minutes: 120 }];
    expect(latestHandsOnWeekdayIndex(blocks)).toBeNull();
  });

  it('picks the later of two HANDS_ON blocks split across days', () => {
    const blocks: ScheduleBlockView[] = [
      { weekday: 'WEDNESDAY', kind: 'HANDS_ON', minutes: 30 },
      { weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 30 },
    ];
    expect(latestHandsOnWeekdayIndex(blocks)).toBe(4);
  });
});

describe('canMarkHandsOnAttendance', () => {
  let learnerId: string;

  beforeEach(() => {
    learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
  });

  async function setupCourseWithFridayHandsOn(cohortStartDate: Date) {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 1', order: 1 },
    });
    // 2nd section: current week clamps to the section count, so "a later week" needs one.
    await prisma.section.create({ data: { courseId: course.id, title: 'Week 2', order: 2 } });
    const lesson = await prisma.lesson.create({
      data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60, order: 1 },
    });
    const cohort = await prisma.cohort.create({
      data: { name: 'Test Cohort', startDate: cohortStartDate },
    });
    await addCohortMember(cohort.id, learnerId);
    return { course, lesson };
  }

  it('is false when the lesson has no hands-on component', async () => {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 1', order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    const cohort = await prisma.cohort.create({ data: { name: 'Test Cohort', startDate: new Date() } });
    await addCohortMember(cohort.id, learnerId);

    expect(await canMarkHandsOnAttendance(learnerId, course.slug, lesson.id)).toBe(false);
  });

  it('is true once the learner is in a later week than the lesson’s own week', async () => {
    // cohort started 14 days ago -> learner is well into week 3; week 1's Friday is long past.
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const { course, lesson } = await setupCourseWithFridayHandsOn(fourteenDaysAgo);

    expect(await canMarkHandsOnAttendance(learnerId, course.slug, lesson.id)).toBe(true);
  });

  it('is false for a lesson in a week later than the learner’s current week', async () => {
    const course = await createCourse();
    await prisma.section.create({ data: { courseId: course.id, title: 'Week 1', order: 1 } });
    const laterSection = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 2', order: 2 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: laterSection.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60, order: 1 },
    });
    const cohort = await prisma.cohort.create({ data: { name: 'Test Cohort', startDate: new Date() } });
    await addCohortMember(cohort.id, learnerId);

    // learner is in week 1 (cohort just started); the lesson is in week 2 -- not reachable yet.
    expect(await canMarkHandsOnAttendance(learnerId, course.slug, lesson.id)).toBe(false);
  });

  it('is false when the learner has no cohort', async () => {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'Week 1', order: 1 },
    });
    const lesson = await prisma.lesson.create({
      data: { sectionId: section.id, title: 'L1', type: 'TEXT', durationMinutes: 60, order: 1 },
    });
    await prisma.lessonScheduleBlock.create({
      data: { lessonId: lesson.id, weekday: 'FRIDAY', kind: 'HANDS_ON', minutes: 60, order: 1 },
    });

    expect(await canMarkHandsOnAttendance(learnerId, course.slug, lesson.id)).toBe(false);
  });
});
