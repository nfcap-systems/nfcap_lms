import { prisma } from '@/lib/prisma';
import { getAllCourses } from '@/lib/data/courses';
import { getCourseWeeklySyllabus, computeWeekStatus, type WeekPlan } from '@/lib/data/weekly-schedule';

/** Nightly sweep (wired into src/app/api/cron/wioa-follow-up/route.ts). Cohort-only: a
 * self-enrolled learner's enrollment is simply never among the ones this query selects, so it
 * never gets a CourseWeekStatus row -- no explicit skip branch needed. One query per shape
 * (CohortMembership, Enrollment, LessonTimeSpent), not a per-learner loop, per CLAUDE.md's
 * performance conventions. */
export async function runWeeklyHoursStatusSweep(): Promise<{ checked: number; written: number }> {
  const memberships = await prisma.cohortMembership.findMany({
    select: { learnerId: true, cohort: { select: { startDate: true } } },
  });
  if (memberships.length === 0) return { checked: 0, written: 0 };
  const startDateByLearner = new Map(memberships.map((m) => [m.learnerId, m.cohort.startDate]));

  // Small, bounded, admin-managed list -- one call, not a per-learner loop (same trade-off
  // /admin/analytics' own data layer already makes).
  const courses = await getAllCourses(); // ordered by pathwayOrder asc; AdminCourse.id IS the slug
  const offsetBySlug = new Map<string, number>();
  let runningOffset = 0;
  for (const course of courses) {
    offsetBySlug.set(course.id, runningOffset);
    runningOffset += course.sections.length;
  }
  const courseBySlug = new Map(courses.map((c) => [c.id, c]));

  const syllabusCache = new Map<string, WeekPlan[]>();
  async function syllabusFor(slug: string): Promise<WeekPlan[]> {
    let cached = syllabusCache.get(slug);
    if (!cached) {
      cached = await getCourseWeeklySyllabus(slug);
      syllabusCache.set(slug, cached);
    }
    return cached;
  }

  const learnerIds = [...startDateByLearner.keys()];
  const enrollments = await prisma.enrollment.findMany({
    where: { learnerId: { in: learnerIds } },
    select: { id: true, learnerId: true, course: { select: { slug: true } } },
  });

  const timeRows = await prisma.lessonTimeSpent.findMany({
    where: { enrollmentId: { in: enrollments.map((e) => e.id) } },
    select: { enrollmentId: true, lessonId: true, seconds: true, handsOnSeconds: true },
  });
  const timeByEnrollment = new Map<string, Map<string, { classroomSeconds: number; handsOnSeconds: number }>>();
  for (const row of timeRows) {
    const perLesson = timeByEnrollment.get(row.enrollmentId) ?? new Map();
    perLesson.set(row.lessonId, { classroomSeconds: row.seconds, handsOnSeconds: row.handsOnSeconds });
    timeByEnrollment.set(row.enrollmentId, perLesson);
  }

  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  const todayWeekdayIndex = Math.min(Math.max(new Date().getDay() - 1, 0), 4); // Sun/Sat clamp to Mon/Fri

  let checked = 0;
  let written = 0;

  for (const enrollment of enrollments) {
    const startDate = startDateByLearner.get(enrollment.learnerId);
    const offset = offsetBySlug.get(enrollment.course.slug);
    const course = courseBySlug.get(enrollment.course.slug);
    if (!startDate || offset === undefined || !course || course.sections.length === 0) continue;

    const syllabus = await syllabusFor(enrollment.course.slug);
    const pathwayWeek = Math.floor((Date.now() - startDate.getTime()) / msPerWeek) + 1;
    const weekNumber = Math.min(Math.max(pathwayWeek - offset, 1), course.sections.length);
    const weekPlan = syllabus[weekNumber - 1];
    const section = course.sections[weekNumber - 1];
    if (!weekPlan || !section) continue;

    checked++;

    const perLesson = timeByEnrollment.get(enrollment.id);
    let classroomSeconds = 0;
    let handsOnSeconds = 0;
    for (const lesson of section.lessons) {
      const time = perLesson?.get(lesson.id);
      if (!time) continue;
      classroomSeconds += time.classroomSeconds;
      handsOnSeconds += time.handsOnSeconds;
    }

    const status = computeWeekStatus(weekPlan.blocks, { classroomSeconds, handsOnSeconds }, todayWeekdayIndex);
    if (!status) continue; // no plan for this week -- nothing to report on

    await prisma.courseWeekStatus.upsert({
      where: { enrollmentId_weekNumber: { enrollmentId: enrollment.id, weekNumber } },
      update: { classroomMet: status.classroomMet, handsOnMet: status.handsOnMet },
      create: {
        enrollmentId: enrollment.id,
        weekNumber,
        classroomMet: status.classroomMet,
        handsOnMet: status.handsOnMet,
      },
    });
    written++;
  }

  return { checked, written };
}
