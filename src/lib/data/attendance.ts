import { prisma } from '@/lib/prisma';
import { getLearnerRoster } from '@/lib/data/learners';
import { getHandsOnAttendanceForCourse } from '@/lib/data/weekly-schedule';

export type AttendanceLesson = {
  lessonId: string;
  title: string;
  handsOnMinutes: number;
  /** The lesson's hands-on session has happened for this cohort, so attendance can be recorded. */
  eligible: boolean;
};

export type AttendanceRoster = {
  lessons: AttendanceLesson[];
  learners: { id: string; name: string; email: string }[];
  /** `${learnerId}:${lessonId}` → ISO time attendance was marked. Absent = not marked. */
  marked: Record<string, string>;
};

/** Cohort members enrolled in the course (only they can be marked), the course's hands-on lessons,
 * and who is already marked. Eligibility depends on the cohort's start date, which every member
 * shares, so it is read once through the first member rather than per learner. */
export async function getAttendanceRoster(
  cohortId: string,
  courseSlug: string,
): Promise<AttendanceRoster> {
  const memberships = await prisma.cohortMembership.findMany({
    where: { cohortId },
    select: { learnerId: true },
  });
  const enrollments = await prisma.enrollment.findMany({
    where: { learnerId: { in: memberships.map((m) => m.learnerId) }, course: { slug: courseSlug } },
    select: { id: true, learnerId: true },
  });
  if (enrollments.length === 0) return { lessons: [], learners: [], marked: {} };

  const [roster, lessonRows, timeRows] = await Promise.all([
    getLearnerRoster(),
    getHandsOnAttendanceForCourse(enrollments[0].learnerId, courseSlug),
    prisma.lessonTimeSpent.findMany({
      where: { enrollmentId: { in: enrollments.map((e) => e.id) }, handsOnMarkedAt: { not: null } },
      select: { enrollmentId: true, lessonId: true, handsOnMarkedAt: true },
    }),
  ]);

  const learnerByEnrollment = new Map(enrollments.map((e) => [e.id, e.learnerId]));
  const marked: Record<string, string> = {};
  for (const t of timeRows) {
    marked[`${learnerByEnrollment.get(t.enrollmentId)}:${t.lessonId}`] =
      t.handsOnMarkedAt!.toISOString();
  }

  const rosterById = new Map(roster.map((l) => [l.id, l]));
  return {
    lessons: lessonRows.map((r) => ({
      lessonId: r.lessonId,
      title: r.lessonTitle,
      handsOnMinutes: r.handsOnMinutes,
      eligible: r.eligible,
    })),
    learners: enrollments
      .map((e) => ({
        id: e.learnerId,
        name: rosterById.get(e.learnerId)?.name ?? 'Unknown learner',
        email: rosterById.get(e.learnerId)?.email ?? '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    marked,
  };
}
