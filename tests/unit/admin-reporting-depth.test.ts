import { describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  getAtRiskLearners,
  getBehindOnHoursLearners,
  getCohortCompletionTrend,
  getTimeToComplete,
} from '@/lib/data/reporting';
import {
  createCohort,
  addCohortMember,
  createCourseWithOneLesson,
  enrollLearner,
  fakeUserId,
} from '../setup/fixtures';

// getAtRiskLearners joins learner name/email from the roster, which normally reads Supabase
// Auth Admin — not reachable from this test DB. Same mocking pattern as other unit tests that
// stub an external-service boundary (e.g. tests/unit/wioa-upload-cap.test.ts's storage mock).
vi.mock('@/lib/data/learners', () => ({
  getLearnerRoster: vi.fn(async () => []),
}));

async function enrollAndCertify(learnerId: string, courseId: string, lessonId: string) {
  const enrollment = await prisma.enrollment.upsert({
    where: { learnerId_courseId: { learnerId, courseId } },
    update: {},
    create: { learnerId, courseId },
  });
  await prisma.completedLesson.upsert({
    where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
    update: {},
    create: { enrollmentId: enrollment.id, lessonId },
  });
  const evidence = await prisma.evidenceSubmission.create({
    data: { enrollmentId: enrollment.id, description: 'done', status: 'APPROVED' },
  });
  await prisma.certificate.create({
    data: {
      enrollmentId: enrollment.id,
      evidenceSubmissionId: evidence.id,
      certificateCode: `CERT-${enrollment.id}`,
    },
  });
  return enrollment;
}

describe('getCohortCompletionTrend', () => {
  it('reports 0% at every checkpoint for a cohort with no completions', async () => {
    const { course } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    await prisma.enrollment.create({ data: { learnerId, courseId: course.id } });

    const trend = await getCohortCompletionTrend(cohort.id, 3);
    expect(trend).toHaveLength(3);
    expect(trend.every((p) => p.avgCompletionPercent === 0)).toBe(true);
  });

  it('only counts a certificate at checkpoints on or after it was issued', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await enrollAndCertify(learnerId, course.id, lesson.id);

    // Backdate the certificate to 3 weeks ago so the most recent checkpoint sees it but an
    // earlier one (5 weeks ago) does not.
    const threeWeeksAgo = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000);
    await prisma.certificate.update({
      where: { enrollmentId: enrollment.id },
      data: { issuedAt: threeWeeksAgo },
    });

    const trend = await getCohortCompletionTrend(cohort.id, 6);
    expect(trend[trend.length - 1].avgCompletionPercent).toBe(100); // today
    expect(trend[0].avgCompletionPercent).toBe(0); // 5 weeks ago, before the certificate existed
  });
});

describe('getTimeToComplete', () => {
  it('returns null with zero completions, not a NaN/0 average', async () => {
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);

    const result = await getTimeToComplete(cohort.id);
    expect(result).toEqual({ avgDays: null, completedCount: 0 });
  });

  it('computes average days from enrollment to certificate', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await enrollAndCertify(learnerId, course.id, lesson.id);

    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { enrolledAt: tenDaysAgo },
    });

    const result = await getTimeToComplete(cohort.id);
    expect(result.completedCount).toBe(1);
    expect(result.avgDays).toBeGreaterThanOrEqual(9);
    expect(result.avgDays).toBeLessThanOrEqual(10);
  });
});

describe('getAtRiskLearners', () => {
  it('flags a learner with no activity at all', async () => {
    const { course } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    await prisma.enrollment.create({ data: { learnerId, courseId: course.id } });

    const atRisk = await getAtRiskLearners(cohort.id, 14);
    expect(atRisk).toHaveLength(1);
    expect(atRisk[0].daysSinceActivity).toBeNull();
  });

  it('does not flag a learner active within the stale window', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await prisma.enrollment.create({ data: { learnerId, courseId: course.id } });
    await prisma.completedLesson.create({
      data: { enrollmentId: enrollment.id, lessonId: lesson.id },
    });

    const atRisk = await getAtRiskLearners(cohort.id, 14);
    expect(atRisk).toHaveLength(0);
  });

  it('does not flag a learner who has already finished every course', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    await enrollAndCertify(learnerId, course.id, lesson.id);

    const atRisk = await getAtRiskLearners(cohort.id, 14);
    expect(atRisk).toHaveLength(0);
  });
});

describe('getBehindOnHoursLearners', () => {
  it('returns nothing for a cohort with no CourseWeekStatus rows', async () => {
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);

    const behind = await getBehindOnHoursLearners(cohort.id);
    expect(behind).toHaveLength(0);
  });

  it('flags a learner with an unmet CourseWeekStatus row and reports which requirement failed', async () => {
    const { course } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await enrollLearner(learnerId, course.id);
    await prisma.courseWeekStatus.create({
      data: {
        enrollmentId: enrollment.id,
        weekNumber: 2,
        classroomMet: true,
        handsOnMet: false,
      },
    });

    const behind = await getBehindOnHoursLearners(cohort.id);
    expect(behind).toHaveLength(1);
    expect(behind[0]).toMatchObject({
      courseTitle: course.title,
      weekNumber: 2,
      classroomMet: true,
      handsOnMet: false,
    });
  });

  it('does not flag a learner whose latest week met both requirements', async () => {
    const { course } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await enrollLearner(learnerId, course.id);
    await prisma.courseWeekStatus.create({
      data: { enrollmentId: enrollment.id, weekNumber: 1, classroomMet: true, handsOnMet: true },
    });

    const behind = await getBehindOnHoursLearners(cohort.id);
    expect(behind).toHaveLength(0);
  });

  it('surfaces only the most recent (highest week number) unmet row per enrollment', async () => {
    const { course } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await enrollLearner(learnerId, course.id);
    await prisma.courseWeekStatus.create({
      data: { enrollmentId: enrollment.id, weekNumber: 1, classroomMet: false, handsOnMet: true },
    });
    await prisma.courseWeekStatus.create({
      data: { enrollmentId: enrollment.id, weekNumber: 2, classroomMet: true, handsOnMet: false },
    });

    const behind = await getBehindOnHoursLearners(cohort.id);
    expect(behind).toHaveLength(1);
    expect(behind[0].weekNumber).toBe(2);
    expect(behind[0].handsOnMet).toBe(false);
  });

  it('does not flag a learner who failed a past week but has since caught up', async () => {
    const { course } = await createCourseWithOneLesson();
    const cohort = await createCohort();
    const learnerId = fakeUserId();
    await addCohortMember(cohort.id, learnerId);
    const enrollment = await enrollLearner(learnerId, course.id);
    await prisma.courseWeekStatus.create({
      data: { enrollmentId: enrollment.id, weekNumber: 2, classroomMet: false, handsOnMet: true },
    });
    await prisma.courseWeekStatus.create({
      data: { enrollmentId: enrollment.id, weekNumber: 5, classroomMet: true, handsOnMet: true },
    });

    const behind = await getBehindOnHoursLearners(cohort.id);
    expect(behind).toHaveLength(0);
  });
});
