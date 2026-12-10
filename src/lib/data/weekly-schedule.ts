import { prisma } from '@/lib/prisma';
import { getAllCourses } from '@/lib/data/courses';

const WEEKDAY_ORDER = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] as const;
type Weekday = (typeof WEEKDAY_ORDER)[number];

export type ScheduleBlockView = {
  weekday: Weekday;
  kind: 'LECTURE' | 'HANDS_ON' | 'REVIEW';
  minutes: number;
};

export type WeekPlan = {
  weekNumber: number;
  sectionId: string;
  sectionTitle: string;
  blocks: ScheduleBlockView[];
};

/** Sum of every earlier-`pathwayOrder` course's section count. There is exactly one `Pathway`
 * row in this project today (src/lib/data/pathway.ts's own comment) -- this assumes that and does
 * not need a multi-pathway branch; flagged, not silently handled, if that ever changes.
 * `courseId` here is AdminCourse.id, which IS the DB's slug (courses.ts's mapCourse). */
export async function getCourseWeekOffset(courseId: string): Promise<number> {
  const courses = await getAllCourses(); // already ordered by pathwayOrder asc
  const target = courses.find((c) => c.id === courseId);
  if (!target) return 0;
  return courses
    .filter((c) => c.pathwayOrder < target.pathwayOrder)
    .reduce((sum, c) => sum + c.sections.length, 0);
}

export async function getCourseWeeklySyllabus(courseSlug: string): Promise<WeekPlan[]> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: {
      sections: {
        orderBy: { order: 'asc' },
        select: {
          id: true,
          title: true,
          lessons: {
            select: {
              scheduleBlocks: { select: { weekday: true, kind: true, minutes: true } },
            },
          },
        },
      },
    },
  });
  if (!course) return [];
  return course.sections.map((section, index) => ({
    weekNumber: index + 1,
    sectionId: section.id,
    sectionTitle: section.title,
    blocks: section.lessons.flatMap((lesson) => lesson.scheduleBlocks),
  }));
}

export async function getLearnerCohortStartDate(learnerId: string): Promise<Date | null> {
  const membership = await prisma.cohortMembership.findFirst({
    where: { learnerId },
    select: { cohort: { select: { startDate: true } } },
  });
  return membership?.cohort.startDate ?? null;
}

/** Clamps to `[1, totalWeeksOfThisCourse]` -- a learner who hasn't reached this course's start
 * week yet (per the pathway's back-to-back assumption) or has passed its last week still gets a
 * concrete current week rather than an out-of-range number. Returns null only when the learner
 * has no cohort membership at all. */
export async function getCurrentCohortWeekNumber(
  learnerId: string,
  courseSlug: string,
): Promise<number | null> {
  const startDate = await getLearnerCohortStartDate(learnerId);
  if (!startDate) return null;

  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: { id: true, sections: { select: { id: true } } },
  });
  if (!course || course.sections.length === 0) return null;

  const offset = await getCourseWeekOffset(courseSlug);
  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  const pathwayWeek = Math.floor((Date.now() - startDate.getTime()) / msPerWeek) + 1;
  const courseWeek = pathwayWeek - offset;
  return Math.min(Math.max(courseWeek, 1), course.sections.length);
}

/** `shortcut: ignores cohort/learner timezone for proration; upgrade if a specific cohort's real
 * class days start landing on the wrong side of this calculation in practice.` */
export function computeExpectedMinutesByToday(
  blocks: ScheduleBlockView[],
  todayWeekdayIndex: number,
  category: 'classroom' | 'handsOn',
): number {
  const kinds = category === 'classroom' ? ['LECTURE', 'REVIEW'] : ['HANDS_ON'];
  return blocks
    .filter(
      (b) => kinds.includes(b.kind) && WEEKDAY_ORDER.indexOf(b.weekday) <= todayWeekdayIndex,
    )
    .reduce((sum, b) => sum + b.minutes, 0);
}

function fullWeekMinutes(blocks: ScheduleBlockView[], category: 'classroom' | 'handsOn'): number {
  return computeExpectedMinutesByToday(blocks, WEEKDAY_ORDER.length - 1, category);
}

export function meetsThreshold(actualSeconds: number, expectedMinutes: number): boolean {
  return actualSeconds >= expectedMinutes * 60 * 0.8;
}

/** Null when the week's full-week planned total is 0 in both categories -- no plan means nothing
 * to report on, not a fabricated "met" or a false "not met". */
export function computeWeekStatus(
  blocks: ScheduleBlockView[],
  actual: { classroomSeconds: number; handsOnSeconds: number },
  todayWeekdayIndex: number,
): { classroomMet: boolean; handsOnMet: boolean } | null {
  const totalClassroom = fullWeekMinutes(blocks, 'classroom');
  const totalHandsOn = fullWeekMinutes(blocks, 'handsOn');
  if (totalClassroom === 0 && totalHandsOn === 0) return null;

  const expectedClassroom = computeExpectedMinutesByToday(blocks, todayWeekdayIndex, 'classroom');
  const expectedHandsOn = computeExpectedMinutesByToday(blocks, todayWeekdayIndex, 'handsOn');
  return {
    classroomMet: meetsThreshold(actual.classroomSeconds, expectedClassroom),
    handsOnMet: meetsThreshold(actual.handsOnSeconds, expectedHandsOn),
  };
}
