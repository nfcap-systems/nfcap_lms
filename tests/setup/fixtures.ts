import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';

export function fakeUserId(): string {
  return randomUUID();
}

export async function createCourse(
  overrides: Partial<{ slug: string; access: 'OPEN' | 'RESTRICTED' }> = {},
) {
  const slug = overrides.slug ?? `course-${randomUUID()}`;
  // The migration seeds 'default-pathway', but tests/setup/db-reset.ts truncates every table
  // (Pathway included) after each test — upsert it back rather than relying on the one-time
  // migration seed to survive past the first test in the suite.
  await prisma.pathway.upsert({
    where: { id: 'default-pathway' },
    update: {},
    create: { id: 'default-pathway', name: 'Flooring Apprenticeship', isDefault: true },
  });
  return prisma.course.create({
    data: {
      slug,
      title: `Test Course ${slug}`,
      description: 'A course for tests.',
      category: 'General',
      access: overrides.access ?? 'OPEN',
      pathwayId: 'default-pathway',
      pathwayOrder: 1,
      evidencePrompt: 'Submit a photo of the finished work.',
    },
  });
}

/** Creates a course with exactly one section/lesson, so "all lessons complete" is a single
 * CompletedLesson row — enough for tests that need to reach the evidence step without driving
 * an entire course's content through the UI. */
export async function createCourseWithOneLesson(
  overrides: Partial<{ slug: string; access: 'OPEN' | 'RESTRICTED' }> = {},
) {
  const course = await createCourse(overrides);
  const section = await prisma.section.create({
    data: { courseId: course.id, title: 'Section 1', order: 1 },
  });
  const lesson = await prisma.lesson.create({
    data: { sectionId: section.id, title: 'Lesson 1', type: 'TEXT', durationMinutes: 5, order: 1 },
  });
  return { course, section, lesson };
}

/** Enrolls a learner and fast-forwards them straight to the evidence step (lesson complete, quiz
 * passed) by writing the prerequisite rows directly, skipping the UI walk through course content. */
export async function enrollAndCompleteLesson(
  learnerId: string,
  courseId: string,
  lessonId: string,
) {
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
  await prisma.quizAttempt.create({
    data: { enrollmentId: enrollment.id, scorePercent: 100, passed: true },
  });
  return enrollment;
}

export async function createCohort(overrides: Partial<{ name: string; isActive: boolean }> = {}) {
  return prisma.cohort.create({
    data: {
      name: overrides.name ?? `Cohort ${randomUUID()}`,
      startDate: new Date(),
      isActive: overrides.isActive ?? false,
    },
  });
}

export async function addCohortMember(cohortId: string, learnerId: string) {
  return prisma.cohortMembership.create({ data: { cohortId, learnerId } });
}

export async function enrollLearner(learnerId: string, courseId: string) {
  return prisma.enrollment.upsert({
    where: { learnerId_courseId: { learnerId, courseId } },
    update: {},
    create: { learnerId, courseId },
  });
}

export async function createAppointment(params: {
  masterCaseId: string;
  type?: import('@/generated/prisma/enums').AppointmentType;
  scheduledAt: Date;
}) {
  return prisma.appointment.create({
    data: {
      masterCaseId: params.masterCaseId,
      type: params.type ?? 'INTAKE',
      scheduledAt: params.scheduledAt,
    },
  });
}

export async function createWorkforceBoard() {
  return prisma.workforceBoard.create({
    data: {
      name: `Test Board ${randomUUID()}`,
      county: 'Test County',
      serviceArea: 'Test Area',
      phone: '555-0100',
      email: 'board@example.test',
      address: '123 Test St',
    },
  });
}

export async function createDocumentRequirement(workforceBoardId: string, name = 'Proof of ID') {
  return prisma.wioaDocumentRequirement.create({
    data: {
      workforceBoardId,
      name,
      description: `${name} requirement`,
    },
  });
}

/** Creates (or reuses) the learner's master WioaCase at a given eligibility status
 * (docs/plans/wioa-spec-alignment-kickoff.md #1). */
export async function createWioaMasterCase(params: {
  learnerId: string;
  workforceBoardId?: string;
  status?: import('@/generated/prisma/enums').WioaEligibilityStatus;
  assignedPartnerStaffId?: string;
}) {
  return prisma.wioaCase.upsert({
    where: { learnerId: params.learnerId },
    create: {
      learnerId: params.learnerId,
      workforceBoardId: params.workforceBoardId,
      assignedPartnerStaffId: params.assignedPartnerStaffId,
      status: params.status ?? 'REGISTERED',
    },
    update: {
      workforceBoardId: params.workforceBoardId,
      assignedPartnerStaffId: params.assignedPartnerStaffId,
      status: params.status ?? 'REGISTERED',
    },
  });
}

/** Creates a WioaCourseCase (funding request) under an already-WIOA_ELIGIBLE master case, at a
 * given funding status. */
export async function createWioaCourseCase(params: {
  learnerId: string;
  courseId: string;
  masterCaseId: string;
  status?: import('@/generated/prisma/enums').WioaFundingStatus;
}) {
  return prisma.wioaCourseCase.create({
    data: {
      learnerId: params.learnerId,
      courseId: params.courseId,
      masterCaseId: params.masterCaseId,
      status: params.status ?? 'ETPL_TRAINING_REQUESTED',
    },
  });
}
