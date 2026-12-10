import { prisma } from '@/lib/prisma';
import { getAllCourses } from '@/lib/data/courses';
import {
  latestHandsOnWeekdayIndex,
  type ScheduleBlockView,
  type WeekPlan,
} from '@/lib/weekly-schedule-calc';

export type { ScheduleBlockView, WeekPlan };
export {
  computeExpectedMinutesByToday,
  meetsThreshold,
  computeWeekStatus,
} from '@/lib/weekly-schedule-calc';

/** Mon-Fri map to WEEKDAY_ORDER's 0-4; weekend days map past Friday (5), since every scheduled
 * weekday that week has by then already occurred. */
function todayWeekdayIndex(): number {
  const jsDay = new Date().getDay(); // 0=Sun..6=Sat
  if (jsDay === 0) return 5; // Sunday: past Friday
  if (jsDay === 6) return 5; // Saturday: past Friday
  return jsDay - 1; // Mon(1)->0 .. Fri(5)->4
}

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
              id: true,
              title: true,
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
    blocks: section.lessons.flatMap((lesson) =>
      lesson.scheduleBlocks.map((block) => ({
        ...block,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
      })),
    ),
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

/** True once this lesson's hands-on session could actually have happened for this learner --
 * "on or after that weekday has occurred at least once", never "today is exactly that weekday",
 * so a learner who falls behind and catches up later still gets credit. False when the lesson has
 * no hands-on component, or the learner has no cohort (should not happen post-signup-assignment,
 * but defended anyway). */
export async function canMarkHandsOnAttendance(
  learnerId: string,
  courseSlug: string,
  lessonId: string,
): Promise<boolean> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: {
      sections: {
        orderBy: { order: 'asc' },
        select: {
          lessons: {
            select: { id: true, scheduleBlocks: { select: { weekday: true, kind: true, minutes: true } } },
          },
        },
      },
    },
  });
  if (!course) return false;

  const sectionIndex = course.sections.findIndex((s) => s.lessons.some((l) => l.id === lessonId));
  if (sectionIndex === -1) return false;
  const lesson = course.sections[sectionIndex].lessons.find((l) => l.id === lessonId)!;

  const latestIdx = latestHandsOnWeekdayIndex(lesson.scheduleBlocks as ScheduleBlockView[]);
  if (latestIdx === null) return false;

  const currentWeek = await getCurrentCohortWeekNumber(learnerId, courseSlug);
  if (currentWeek === null) return false;

  const lessonWeekNumber = sectionIndex + 1;
  if (lessonWeekNumber < currentWeek) return true;
  if (lessonWeekNumber > currentWeek) return false;
  return todayWeekdayIndex() >= latestIdx;
}

export type HandsOnAttendanceRow = {
  lessonId: string;
  lessonTitle: string;
  handsOnMinutes: number;
  markedAt: string | null;
  eligible: boolean;
};

/** Every hands-on-bearing lesson in a course, with this learner's marked status and
 * markHandsOnAttendance eligibility -- for the Admin attendance-marking UI
 * (LearnerProfileView's Enrollment tab). One course query, one currentWeek lookup, one
 * LessonTimeSpent query -- not canMarkHandsOnAttendance called per lesson in a loop. */
export async function getHandsOnAttendanceForCourse(
  learnerId: string,
  courseSlug: string,
): Promise<HandsOnAttendanceRow[]> {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: {
      id: true,
      sections: {
        orderBy: { order: 'asc' },
        select: {
          lessons: {
            select: {
              id: true,
              title: true,
              handsOnMinutes: true,
              scheduleBlocks: { select: { weekday: true, kind: true, minutes: true } },
            },
          },
        },
      },
    },
  });
  if (!course) return [];

  const currentWeek = await getCurrentCohortWeekNumber(learnerId, courseSlug);
  const enrollment = await prisma.enrollment.findUnique({
    where: { learnerId_courseId: { learnerId, courseId: course.id } },
    select: { id: true },
  });
  const timeRows = enrollment
    ? await prisma.lessonTimeSpent.findMany({
        where: { enrollmentId: enrollment.id },
        select: { lessonId: true, handsOnMarkedAt: true },
      })
    : [];
  const markedAtByLessonId = new Map(timeRows.map((t) => [t.lessonId, t.handsOnMarkedAt]));

  const rows: HandsOnAttendanceRow[] = [];
  course.sections.forEach((section, sectionIndex) => {
    for (const lesson of section.lessons) {
      if (lesson.handsOnMinutes === 0) continue;
      const latestIdx = latestHandsOnWeekdayIndex(lesson.scheduleBlocks as ScheduleBlockView[]);
      let eligible = false;
      if (latestIdx !== null && currentWeek !== null) {
        const lessonWeekNumber = sectionIndex + 1;
        if (lessonWeekNumber < currentWeek) eligible = true;
        else if (lessonWeekNumber === currentWeek) eligible = todayWeekdayIndex() >= latestIdx;
      }
      rows.push({
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        handsOnMinutes: lesson.handsOnMinutes,
        markedAt: markedAtByLessonId.get(lesson.id)?.toISOString() ?? null,
        eligible,
      });
    }
  });
  return rows;
}
