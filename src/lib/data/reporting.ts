import { prisma } from '@/lib/prisma';
import { getAllCourses } from './courses';
import { getLearnerRoster } from './learners';

/** Admin Reporting Depth (Phase 6 #6). Everything here derives from existing per-row timestamps
 * (CompletedLesson.completedAt, Certificate.issuedAt, QuizAttempt.submittedAt,
 * LessonTimeSpent.updatedAt) rather than a point-in-time snapshot table — same principle as
 * Phase 1's "Hour-Derivable Progress History," which needed zero schema change for the same
 * reason. `EnrollmentSnapshot` exists in the schema but is deliberately left unused by this file;
 * see docs/plans/phase6-quiz-reporting-kickoff.md. */

export type CohortTrendPoint = { date: string; avgCompletionPercent: number };

/** Completion is "courses in the pathway with an issued Certificate," the same definition
 * `getAllCohorts`'s `avgCompletion` already uses — this just evaluates that definition at `weeks`
 * weekly checkpoints in the past instead of only today, using Certificate.issuedAt. */
export async function getCohortCompletionTrend(
  cohortId: string,
  weeks = 8,
): Promise<CohortTrendPoint[]> {
  const [memberships, courses] = await Promise.all([
    prisma.cohortMembership.findMany({ where: { cohortId }, select: { learnerId: true } }),
    getAllCourses(),
  ]);
  const learnerIds = memberships.map((m) => m.learnerId);
  if (learnerIds.length === 0 || courses.length === 0) {
    return Array.from({ length: weeks }, (_, i) => ({
      date: checkpointDate(weeks - 1 - i)
        .toISOString()
        .slice(0, 10),
      avgCompletionPercent: 0,
    }));
  }

  const certificates = await prisma.certificate.findMany({
    where: { enrollment: { learnerId: { in: learnerIds } } },
    select: { issuedAt: true, enrollment: { select: { learnerId: true } } },
  });

  const totalCourses = courses.length;
  return Array.from({ length: weeks }, (_, i) => {
    const checkpoint = checkpointDate(weeks - 1 - i);
    const completedByLearner = new Map<string, number>();
    for (const cert of certificates) {
      if (cert.issuedAt > checkpoint) continue;
      const learnerId = cert.enrollment.learnerId;
      completedByLearner.set(learnerId, (completedByLearner.get(learnerId) ?? 0) + 1);
    }
    const rates = learnerIds.map((id) => ((completedByLearner.get(id) ?? 0) / totalCourses) * 100);
    const avgCompletionPercent = Math.round(rates.reduce((a, b) => a + b, 0) / rates.length);
    return { date: checkpoint.toISOString().slice(0, 10), avgCompletionPercent };
  });
}

function checkpointDate(weeksAgo: number): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - weeksAgo * 7);
  return d;
}

export type TimeToComplete = { avgDays: number | null; completedCount: number };

/** Average days from enrollment to certificate across every (learner, course) pair in this
 * cohort that actually finished — null, not 0, when nobody has finished yet. */
export async function getTimeToComplete(cohortId: string): Promise<TimeToComplete> {
  const memberships = await prisma.cohortMembership.findMany({
    where: { cohortId },
    select: { learnerId: true },
  });
  const learnerIds = memberships.map((m) => m.learnerId);
  if (learnerIds.length === 0) return { avgDays: null, completedCount: 0 };

  const certificates = await prisma.certificate.findMany({
    where: { enrollment: { learnerId: { in: learnerIds } } },
    select: { issuedAt: true, enrollment: { select: { enrolledAt: true } } },
  });
  if (certificates.length === 0) return { avgDays: null, completedCount: 0 };

  const msPerDay = 1000 * 60 * 60 * 24;
  const totalDays = certificates.reduce(
    (sum, c) => sum + (c.issuedAt.getTime() - c.enrollment.enrolledAt.getTime()) / msPerDay,
    0,
  );
  return {
    avgDays: Math.round(totalDays / certificates.length),
    completedCount: certificates.length,
  };
}

export type AtRiskLearner = {
  id: string;
  name: string;
  email: string;
  daysSinceActivity: number | null;
};

/** Flags a cohort member as falling behind when their most recent activity, across any course, is
 * older than `staleDays` and they haven't finished every course in the pathway yet. "Most recent
 * activity" is the max of three independent timestamp sources — one query each, grouped in
 * memory, not a per-learner loop. */
export async function getAtRiskLearners(
  cohortId: string,
  staleDays = 14,
): Promise<AtRiskLearner[]> {
  const [memberships, courses, roster] = await Promise.all([
    prisma.cohortMembership.findMany({ where: { cohortId }, select: { learnerId: true } }),
    getAllCourses(),
    getLearnerRoster(),
  ]);
  const learnerIds = memberships.map((m) => m.learnerId);
  if (learnerIds.length === 0) return [];

  const [completedLessons, quizAttempts, lessonTime, certificates] = await Promise.all([
    prisma.completedLesson.groupBy({
      by: ['enrollmentId'],
      where: { enrollment: { learnerId: { in: learnerIds } } },
      _max: { completedAt: true },
    }),
    prisma.quizAttempt.groupBy({
      by: ['enrollmentId'],
      where: { enrollment: { learnerId: { in: learnerIds } } },
      _max: { submittedAt: true },
    }),
    prisma.lessonTimeSpent.groupBy({
      by: ['enrollmentId'],
      where: { enrollment: { learnerId: { in: learnerIds } } },
      _max: { updatedAt: true },
    }),
    prisma.certificate.findMany({
      where: { enrollment: { learnerId: { in: learnerIds } } },
      select: { enrollment: { select: { learnerId: true } } },
    }),
  ]);

  const enrollmentIds = new Set([
    ...completedLessons.map((r) => r.enrollmentId),
    ...quizAttempts.map((r) => r.enrollmentId),
    ...lessonTime.map((r) => r.enrollmentId),
  ]);
  const enrollments =
    enrollmentIds.size === 0
      ? []
      : await prisma.enrollment.findMany({
          where: { id: { in: [...enrollmentIds] } },
          select: { id: true, learnerId: true },
        });
  const learnerByEnrollment = new Map(enrollments.map((e) => [e.id, e.learnerId]));

  const lastActivityByLearner = new Map<string, number>();
  const record = (enrollmentId: string, date: Date | null) => {
    if (!date) return;
    const learnerId = learnerByEnrollment.get(enrollmentId);
    if (!learnerId) return;
    const prev = lastActivityByLearner.get(learnerId) ?? 0;
    lastActivityByLearner.set(learnerId, Math.max(prev, date.getTime()));
  };
  for (const r of completedLessons) record(r.enrollmentId, r._max.completedAt);
  for (const r of quizAttempts) record(r.enrollmentId, r._max.submittedAt);
  for (const r of lessonTime) record(r.enrollmentId, r._max.updatedAt);

  const completedCountByLearner = new Map<string, number>();
  for (const cert of certificates) {
    const id = cert.enrollment.learnerId;
    completedCountByLearner.set(id, (completedCountByLearner.get(id) ?? 0) + 1);
  }

  const rosterById = new Map(roster.map((l) => [l.id, l]));
  const now = Date.now();
  const msPerDay = 24 * 60 * 60 * 1000;

  return (
    learnerIds
      .filter((id) => (completedCountByLearner.get(id) ?? 0) < courses.length)
      .map((id) => {
        const lastActivity = lastActivityByLearner.get(id);
        const daysSinceActivity = lastActivity ? Math.floor((now - lastActivity) / msPerDay) : null;
        return {
          id,
          name: rosterById.get(id)?.name ?? 'Unknown learner',
          email: rosterById.get(id)?.email ?? '',
          daysSinceActivity,
        };
      })
      // No activity recorded at all is at least as concerning as stale activity — include both.
      .filter((l) => l.daysSinceActivity === null || l.daysSinceActivity >= staleDays)
      .sort((a, b) => (b.daysSinceActivity ?? Infinity) - (a.daysSinceActivity ?? Infinity))
  );
}

export type TimeLoggedRow = {
  learnerId: string;
  name: string;
  email: string;
  courseSlug: string;
  courseTitle: string;
  spentSeconds: number;
  targetSeconds: number;
  handsOnSeconds: number;
  handsOnTargetSeconds: number;
  /** Epoch ms of the last time heartbeat for this enrollment, or null if none yet. */
  lastActiveAt: number | null;
};

/** One row per cohort member per enrolled course: classroom time logged vs the course's planned
 * minutes, hands-on time, and when time was last logged. One enrollment query with the time rows
 * nested (no per-learner loop). */
export async function getTimeLogged(cohortId: string): Promise<TimeLoggedRow[]> {
  const [memberships, roster] = await Promise.all([
    prisma.cohortMembership.findMany({ where: { cohortId }, select: { learnerId: true } }),
    getLearnerRoster(),
  ]);
  const learnerIds = memberships.map((m) => m.learnerId);
  if (learnerIds.length === 0) return [];

  const enrollments = await prisma.enrollment.findMany({
    where: { learnerId: { in: learnerIds } },
    select: {
      learnerId: true,
      course: {
        select: {
          slug: true,
          title: true,
          sections: {
            select: { lessons: { select: { durationMinutes: true, handsOnMinutes: true } } },
          },
        },
      },
      lessonTimeSpent: { select: { seconds: true, handsOnSeconds: true, updatedAt: true } },
    },
  });

  const rosterById = new Map(roster.map((l) => [l.id, l]));
  return enrollments.map((e) => {
    const lessons = e.course.sections.flatMap((s) => s.lessons);
    return {
      learnerId: e.learnerId,
      name: rosterById.get(e.learnerId)?.name ?? 'Unknown learner',
      email: rosterById.get(e.learnerId)?.email ?? '',
      courseSlug: e.course.slug,
      courseTitle: e.course.title,
      spentSeconds: e.lessonTimeSpent.reduce((n, t) => n + t.seconds, 0),
      targetSeconds: lessons.reduce((n, l) => n + l.durationMinutes, 0) * 60,
      handsOnSeconds: e.lessonTimeSpent.reduce((n, t) => n + t.handsOnSeconds, 0),
      handsOnTargetSeconds: lessons.reduce((n, l) => n + l.handsOnMinutes, 0) * 60,
      lastActiveAt: e.lessonTimeSpent.reduce<number | null>(
        (max, t) => Math.max(max ?? 0, t.updatedAt.getTime()),
        null,
      ),
    };
  });
}

export type BehindOnHoursLearner = {
  id: string;
  name: string;
  email: string;
  courseTitle: string;
  weekNumber: number;
  classroomMet: boolean;
  handsOnMet: boolean;
};

/** Weekly-hours-tracking (docs/plans/weekly-hours-tracking-kickoff.md) — distinct from
 * `getAtRiskLearners`'s broader "stale activity" flag: this reads `CourseWeekStatus`, the nightly
 * sweep's per-(enrollment, week) record of whether that week's planned classroom/hands-on hours
 * were met, prorated to the day. One row can exist per week per enrollment; only the
 * highest-`weekNumber` (most recent) unmet row per enrollment is surfaced. */
export async function getBehindOnHoursLearners(cohortId: string): Promise<BehindOnHoursLearner[]> {
  const [memberships, roster] = await Promise.all([
    prisma.cohortMembership.findMany({ where: { cohortId }, select: { learnerId: true } }),
    getLearnerRoster(),
  ]);
  const learnerIds = memberships.map((m) => m.learnerId);
  if (learnerIds.length === 0) return [];

  const statuses = await prisma.courseWeekStatus.findMany({
    where: { enrollment: { learnerId: { in: learnerIds } } },
    select: {
      weekNumber: true,
      classroomMet: true,
      handsOnMet: true,
      enrollment: { select: { learnerId: true, course: { select: { title: true } } } },
    },
  });

  // Each enrollment has at most one row per week, frozen once that week ends -- take the
  // most recent week's row (not the most recent *unmet* one) so a learner who has since
  // caught up doesn't stay flagged against a long-past failed week.
  const latestByEnrollmentCourse = new Map<string, (typeof statuses)[number]>();
  for (const s of statuses) {
    const key = `${s.enrollment.learnerId}:${s.enrollment.course.title}`;
    const existing = latestByEnrollmentCourse.get(key);
    if (!existing || s.weekNumber > existing.weekNumber) latestByEnrollmentCourse.set(key, s);
  }

  const rosterById = new Map(roster.map((l) => [l.id, l]));
  return [...latestByEnrollmentCourse.values()]
    .filter((s) => !s.classroomMet || !s.handsOnMet)
    .map((s) => ({
      id: s.enrollment.learnerId,
      name: rosterById.get(s.enrollment.learnerId)?.name ?? 'Unknown learner',
      email: rosterById.get(s.enrollment.learnerId)?.email ?? '',
      courseTitle: s.enrollment.course.title,
      weekNumber: s.weekNumber,
      classroomMet: s.classroomMet,
      handsOnMet: s.handsOnMet,
    }))
    .sort((a, b) => b.weekNumber - a.weekNumber);
}
