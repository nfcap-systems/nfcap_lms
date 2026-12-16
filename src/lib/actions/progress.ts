'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { EvidenceStatus as PrismaEvidenceStatus } from '@/generated/prisma/enums';
import { requireAdmin, requireUser } from './guard';
import { getRole } from '@/lib/supabase/server';
import { logAuditEvent } from './audit';
import { containsSsnPattern } from '@/lib/pii';
import { enforceRateLimit } from '@/lib/rate-limit';
import { uploadEvidenceFile, getEvidenceFileSignedUrl } from '@/lib/supabase/evidence-storage';
import { emitNotification } from '@/lib/notifications/emit';
import {
  getCourseProgress,
  getLearnerProgressMap,
  getCourseUnlocksForLearner,
  getProgressByLearner,
  type EvidenceSubmission,
  type CourseProgress,
  type CourseUnlockRecord,
} from '@/lib/data/progress';
import { getCriterionReview, type CriterionVerdict } from '@/lib/data/criterionReview';
import { getResubmissionContext, type ResubmissionContext } from '@/lib/data/criterionAttempts';
import {
  getFundingStatusForLearners,
  getFundedCaseCount,
  getUpcomingWioaAppointments,
  getWioaCasesForLearner,
  getLearnerProfile,
  type LearnerFundingStatus,
  type UpcomingAppointment,
  type WioaCaseRecord,
  type LearnerProfile,
} from '@/lib/data/wioa';
import {
  getAllCourses,
  getCourseBySlug,
  getCriteriaCountsByCourseSlug,
  type AdminCourse,
} from '@/lib/data/courses';
import { getCourseStatus } from '@/lib/course-status';
import { getCredentialsForLearner, type Credential } from '@/lib/data/credentials';
import { assertSectionUnlockedForLesson, SECTION_LOCKED_MESSAGE } from '@/lib/progress-gate';
import {
  canMarkHandsOnAttendance,
  getHandsOnAttendanceForCourse,
  type HandsOnAttendanceRow,
} from '@/lib/data/weekly-schedule';

/** Expected validation/business-rule failures are returned, not thrown — the same reasoning as
 * WioaActionResult in src/lib/actions/wioa.ts (CLAUDE.md's "Error handling convention",
 * CLAUDE.local.md #11): every exported action below is called from /learner/courses/[courseId]'s
 * family of pages or /admin/reviews, both of which render conditionally on evidence/criterion
 * state, so a thrown error here risks the same "Minified React error #441" swallow. */
export type ProgressActionResult = { ok: true } | { ok: false; error: string };

/** Must be unique per learner, not just per course — `certificateCode` has a global unique
 * constraint, but this used to be built from `courseSlug` alone, so the second learner ever
 * certified for any given course would collide with the first and the certificate insert would
 * fail with a Postgres unique-constraint error. The enrollment id is already globally unique and
 * stable per learner+course, so appending its last 8 characters keeps the code human-legible
 * while guaranteeing uniqueness. */
function buildCertificateCode(courseSlug: string, enrollmentId: string): string {
  const suffix = enrollmentId.slice(-8).toUpperCase();
  return `NFCAP-${courseSlug.toUpperCase().replace(/[^A-Z0-9]/g, '-')}-${suffix}`;
}

function revalidateLearnerViews(learnerId: string, courseSlug: string) {
  revalidatePath(`/learner/courses/${courseSlug}`);
  revalidatePath('/learner');
  revalidatePath('/learner/my-learning');
  revalidatePath('/learner/profile');
  revalidatePath('/learner/portfolio');
  revalidatePath('/learner/certificates');
  // Admin's dashboard/roster/detail all surface learner progress (enrollment counts, pending
  // review counts) — every progress change needs to reach them, not just Admin's own actions.
  revalidatePath('/admin');
  revalidatePath('/admin/learners');
  revalidatePath(`/admin/learners/${learnerId}`);
  revalidatePath(`/admin/learners/${learnerId}/review/${courseSlug}`);
  revalidatePath('/admin/reviews');
}

/** The one enrollment-check point for `enroll`, `markLessonComplete`, `recordQuizAttempt`, and
 * `submitEvidence` (docs/build/WIOA_BUILD_WORKFLOW.md Phase 4 — previously none of the four checked
 * access at all, the RESTRICTED lock was UI-only). Asks exactly one question per
 * docs/wioa/WIOA_INTEGRATION_PLAN.md Section 4: is the course OPEN, or does a CourseUnlock row exist
 * for this learner + course — never WioaCase or LearnerProfile.fundingSource directly. */
async function getOrCreateEnrollment(
  learnerId: string,
  courseSlug: string,
  opts?: { allowDraft?: boolean },
) {
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { id: true, access: true, isPublished: true },
  });

  if (!course.isPublished && !opts?.allowDraft) {
    // SAFE-THROW: converted to { ok: false, error } by every caller, like the restricted check below.
    throw new Error('This course is not available right now.');
  }

  if (course.access === 'RESTRICTED') {
    const unlock = await prisma.courseUnlock.findUnique({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
    });
    // SAFE-THROW: this private helper's every caller (enroll, markLessonComplete,
    // recordQuizAttempt, submitEvidence, submitGuidedEvidence) wraps the call in a try/catch that
    // converts this to { ok: false, error }, same pattern as validateFundingSequencing in wioa.ts.
    if (!unlock) {
      throw new Error('This course is restricted and has not been unlocked for you yet.');
    }
  }

  return prisma.enrollment.upsert({
    where: { learnerId_courseId: { learnerId, courseId: course.id } },
    update: {},
    create: { learnerId, courseId: course.id },
  });
}

/** Module-completion gate (CLAUDE.local.md #9's lesson -- enforce once, server-side, not
 * re-derived per UI surface). Returns true when the gate doesn't apply (course not found, lesson
 * not found on it) -- not this check's concern. */
async function checkSectionUnlocked(
  enrollmentId: string,
  courseSlug: string,
  lessonId: string,
): Promise<boolean> {
  const course = await getCourseBySlug(courseSlug);
  if (!course) return true;
  const [timeRows, completedLessons] = await Promise.all([
    prisma.lessonTimeSpent.findMany({
      where: { enrollmentId },
      select: { lessonId: true, seconds: true, handsOnSeconds: true },
    }),
    prisma.completedLesson.findMany({ where: { enrollmentId }, select: { lessonId: true } }),
  ]);
  const lessonTimeByLessonId = Object.fromEntries(
    timeRows.map((t) => [t.lessonId, { classroomSeconds: t.seconds, handsOnSeconds: t.handsOnSeconds }]),
  );
  return assertSectionUnlockedForLesson(
    course,
    lessonTimeByLessonId,
    lessonId,
    completedLessons.map((c) => c.lessonId),
  );
}

/** Admin assignment path (WIOA_INTEGRATION_PLAN.md Section 4 — "the same 'real assignment
 * mechanism' PRODUCT_CONTEXT.md §15 already defers"). Write path only, no bulk UI — a minimal way
 * to demo a self-pay learner reaching a RESTRICTED course without a WioaCase. */
export async function grantCourseUnlock(learnerId: string, courseSlug: string): Promise<void> {
  const admin = await requireAdmin();
  // AdminCourse.id IS the DB's slug here (src/lib/data/courses.ts's mapCourse — `id: db.slug`,
  // deliberately, so routes/lookups stay on the readable slug everywhere), so the one caller
  // (CourseAccessCard) passing course.id as this param is correct, not a mismatch.
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { id: true },
  });
  await prisma.courseUnlock.upsert({
    where: { learnerId_courseId: { learnerId, courseId: course.id } },
    update: {},
    create: { learnerId, courseId: course.id, source: 'ADMIN_ASSIGNMENT', grantedBy: admin.id },
  });
  await logAuditEvent({
    actor: admin,
    action: 'GRANT_COURSE_UNLOCK',
    targetType: 'CourseUnlock',
    targetId: course.id,
    metadata: { learnerId, courseSlug },
  });
  revalidateLearnerViews(learnerId, courseSlug);
}

export async function enroll(courseSlug: string): Promise<ProgressActionResult> {
  const user = await requireUser();
  try {
    await getOrCreateEnrollment(user.id, courseSlug);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not enroll.' };
  }
  revalidateLearnerViews(user.id, courseSlug);
  return { ok: true };
}

export async function markLessonComplete(
  courseSlug: string,
  lessonId: string,
): Promise<ProgressActionResult> {
  const user = await requireUser();
  try {
    const enrollment = await getOrCreateEnrollment(user.id, courseSlug);
    if (!(await checkSectionUnlocked(enrollment.id, courseSlug, lessonId))) {
      return { ok: false, error: SECTION_LOCKED_MESSAGE };
    }
    await prisma.completedLesson.upsert({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
      update: {},
      create: { enrollmentId: enrollment.id, lessonId },
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not mark this lesson complete.',
    };
  }
  revalidateLearnerViews(user.id, courseSlug);
  return { ok: true };
}

/** Heartbeat from LessonPlayerView while a lesson is in view, called every ~30s. No
 * revalidatePath — this fires far more often than a real progress change and would be a wasted
 * re-render on every tick. `deltaSeconds` is clamped to tolerate normal jitter (a slow tick, a
 * backgrounded tab) without letting a stale/resumed tab (e.g. after laptop sleep) inflate the
 * total with a multi-hour delta. */
export async function recordLessonTime(
  courseSlug: string,
  lessonId: string,
  deltaSeconds: number,
): Promise<ProgressActionResult> {
  const user = await requireUser();
  const clamped = Math.min(Math.max(Math.round(deltaSeconds), 0), 120);
  if (clamped === 0) return { ok: true };
  try {
    const enrollment = await getOrCreateEnrollment(user.id, courseSlug);
    if (!(await checkSectionUnlocked(enrollment.id, courseSlug, lessonId))) {
      return { ok: false, error: SECTION_LOCKED_MESSAGE };
    }
    // shortcut: dedupes concurrent tabs/devices on the same lesson by refusing to credit a row
    // whose time was already bumped within roughly this same heartbeat window — a second tab's
    // heartbeat landing moments after the first one's is dropped instead of double-counted. Not
    // a perfect lock, just a heuristic; upgrade to a real per-session claim if that's ever needed.
    const cutoff = new Date(Date.now() - Math.max(clamped * 1000 - 2000, 0));
    const { count } = await prisma.lessonTimeSpent.updateMany({
      where: { enrollmentId: enrollment.id, lessonId, updatedAt: { lte: cutoff } },
      data: { seconds: { increment: clamped } },
    });
    if (count === 0) {
      try {
        await prisma.lessonTimeSpent.create({
          data: { enrollmentId: enrollment.id, lessonId, seconds: clamped },
        });
      } catch {
        // row already exists — either a genuine duplicate heartbeat (correctly dropped) or lost
        // a create race to another tab's first-ever heartbeat; nothing more to do either way.
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not record time spent on this lesson.',
    };
  }
  return { ok: true };
}

/** Hands-on (OJT) time is Admin-verified attendance, never learner self-report (see
 * docs/superpowers/specs/2026-12-10-attendance-and-weekly-ui-design.md) -- Admin's mark *is* what
 * populates handsOnSeconds, full credit of the lesson's planned minutes at once. Per-lesson
 * upsert: re-marking overwrites handsOnMarkedAt/handsOnMarkedByAdminId, no separate unmark. */
export async function markHandsOnAttendance(
  courseSlug: string,
  learnerId: string,
  lessonId: string,
): Promise<ProgressActionResult> {
  const admin = await requireAdmin();
  try {
    const course = await getCourseBySlug(courseSlug);
    const lesson = course?.sections.flatMap((s) => s.lessons).find((l) => l.id === lessonId);
    if (!lesson) {
      return { ok: false, error: 'Lesson not found.' };
    }
    if (lesson.handsOnMinutes === 0) {
      return { ok: false, error: 'This lesson has no hands-on component.' };
    }
    if (!(await canMarkHandsOnAttendance(learnerId, courseSlug, lessonId))) {
      return { ok: false, error: "This lesson's hands-on session hasn't happened yet." };
    }
    // Admin recording a session that already happened must work even if the course is now a draft.
    const enrollment = await getOrCreateEnrollment(learnerId, courseSlug, { allowDraft: true });
    await prisma.lessonTimeSpent.upsert({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
      update: {
        handsOnSeconds: lesson.handsOnMinutes * 60,
        handsOnMarkedByAdminId: admin.id,
        handsOnMarkedAt: new Date(),
      },
      create: {
        enrollmentId: enrollment.id,
        lessonId,
        handsOnSeconds: lesson.handsOnMinutes * 60,
        handsOnMarkedByAdminId: admin.id,
        handsOnMarkedAt: new Date(),
      },
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not mark hands-on attendance.',
    };
  }
  revalidateLearnerViews(learnerId, courseSlug);
  return { ok: true };
}

export async function recordQuizAttempt(
  courseSlug: string,
  scorePercent: number,
  passed: boolean,
): Promise<ProgressActionResult> {
  const user = await requireUser();
  try {
    const enrollment = await getOrCreateEnrollment(user.id, courseSlug);

    // Quiz Engine Depth (docs/build/LAYER1_DATA_MODEL_DESIGN.md) — Assessment.maxAttempts null
    // means unlimited, reproducing today's behavior exactly for every assessment that hasn't
    // opted into the new field.
    const assessment = await prisma.assessment.findUnique({
      where: { courseId: enrollment.courseId },
      select: { maxAttempts: true },
    });
    if (assessment?.maxAttempts != null) {
      const attemptCount = await prisma.quizAttempt.count({
        where: { enrollmentId: enrollment.id },
      });
      if (attemptCount >= assessment.maxAttempts) {
        return {
          ok: false,
          error: `You have used all ${assessment.maxAttempts} allowed attempts for this quiz.`,
        };
      }
    }

    await prisma.quizAttempt.create({
      data: { enrollmentId: enrollment.id, scorePercent, passed },
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not record this quiz attempt.',
    };
  }
  revalidateLearnerViews(user.id, courseSlug);
  return { ok: true };
}

export async function submitEvidence(
  courseSlug: string,
  description: string,
  file: File | null,
): Promise<ProgressActionResult> {
  const user = await requireUser();
  try {
    await enforceRateLimit(user.id, 'submit-evidence', 20, 15 * 60 * 1000);
    if (containsSsnPattern(description)) {
      return { ok: false, error: 'Evidence description cannot contain a Social Security Number.' };
    }
    const enrollment = await getOrCreateEnrollment(user.id, courseSlug);

    // Uploaded before the DB write (CLAUDE.md performance conventions — never hold a pooler slot
    // across a Storage call). Each submission gets its own storage object, same as WIOA documents —
    // a rejected-then-resubmitted EvidenceSubmission is a new row with a new file, not an overwrite.
    let filePath: string | undefined;
    if (file && file.size > 0) {
      filePath = `${user.id}/${enrollment.id}/${Date.now()}-${file.name}`;
      await uploadEvidenceFile(filePath, file);
    }

    await prisma.evidenceSubmission.create({
      data: {
        enrollmentId: enrollment.id,
        description,
        fileName: file && file.size > 0 ? file.name : undefined,
        filePath,
        status: PrismaEvidenceStatus.PENDING,
      },
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not submit this evidence.',
    };
  }
  revalidateLearnerViews(user.id, courseSlug);
  return { ok: true };
}

/** Short-lived signed URL to view an evidence attachment — the learner who submitted it, or any
 * Admin reviewing it. Never a public URL, same pattern as `getWioaDocumentUrl`. */
export async function getEvidenceFileUrl(evidenceSubmissionId: string): Promise<string> {
  const user = await requireUser();
  const evidence = await prisma.evidenceSubmission.findUniqueOrThrow({
    where: { id: evidenceSubmissionId },
    include: { enrollment: true },
  });
  const isOwner = evidence.enrollment.learnerId === user.id;
  const isAdmin = getRole(user) === 'ADMIN';
  // SAFE-THROW: genuine access control (ownership check), and a one-off data fetch (open-the-
  // file-in-a-new-tab) called from a click handler, not rendered conditionally into the page.
  if (!isOwner && !isAdmin) {
    throw new Error('Not your evidence submission.');
  }
  if (!evidence.filePath) {
    throw new Error('No file attached to this submission.');
  }
  return getEvidenceFileSignedUrl(evidence.filePath);
}

/** Same as `getEvidenceFileUrl`, for a single criterion's own capture (feature #9) rather than the
 * course-level attachment. */
export async function getCriterionFileUrl(criterionAssessmentId: string): Promise<string> {
  const user = await requireUser();
  const assessment = await prisma.criterionAssessment.findUniqueOrThrow({
    where: { id: criterionAssessmentId },
    include: { evidenceSubmission: { include: { enrollment: true } } },
  });
  const isOwner = assessment.evidenceSubmission.enrollment.learnerId === user.id;
  const isAdmin = getRole(user) === 'ADMIN';
  // SAFE-THROW: same reasoning as getEvidenceFileUrl above.
  if (!isOwner && !isAdmin) {
    throw new Error('Not your evidence submission.');
  }
  if (!assessment.learnerFilePath) {
    throw new Error('No file attached to this criterion.');
  }
  return getEvidenceFileSignedUrl(assessment.learnerFilePath);
}

export type GuidedCriterionCapture = {
  criterionId: string;
  description: string;
  file: File | null;
};

/** Feature #9 — LRN06b/c-EvidenceCapture's "Submit evidence" action. One write for the whole
 * attempt rather than a write per criterion: nothing becomes a PENDING EvidenceSubmission (and
 * therefore nothing reaches the reviewer queue, src/app/admin/reviews/page.tsx, which keys off
 * `status === 'pending'`) until every criterion the learner captured along the way is submitted
 * together. Files upload first (CLAUDE.md performance conventions — never hold a pooler slot
 * across a Storage call), then one transaction creates the EvidenceSubmission + all
 * CriterionAssessment rows — a resubmission after `rejected` always lands here fresh, so it's
 * always a new EvidenceSubmission row (and therefore new CriterionAssessment rows), per
 * CriterionAssessment's own doc comment.
 *
 * Feature #10 — targeted resubmission (LRN06e-EvidenceResubmit): when the learner's latest
 * submission was rejected, every criterion already marked Met on it is copied forward into the new
 * submission (`carriedForward: true`, same file/verdict/reviewer) and `captures` must cover only
 * the remaining criteria. The carry-forward set is decided here from the database, never from the
 * client, so a forged capture list can't skip a criterion that wasn't actually met. Gated
 * certification (applyEvidenceStatus) stays correct because carried rows keep `met: true`. */
export async function submitGuidedEvidence(
  courseSlug: string,
  captures: GuidedCriterionCapture[],
): Promise<ProgressActionResult> {
  const user = await requireUser();
  try {
    await enforceRateLimit(user.id, 'submit-evidence', 20, 15 * 60 * 1000);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Too many attempts.' };
  }

  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: {
      id: true,
      assessmentCriteria: { select: { id: true, photoRequired: true } },
    },
  });
  const criterionIds = new Set(course.assessmentCriteria.map((c) => c.id));
  const criterionById = new Map(course.assessmentCriteria.map((c) => [c.id, c]));

  // Feature #10: what the previous (rejected) attempt already got right.
  const previous = await prisma.evidenceSubmission.findFirst({
    where: { enrollment: { learnerId: user.id, courseId: course.id } },
    orderBy: { submittedAt: 'desc' },
    include: { criterionAssessments: { where: { met: true } } },
  });
  const carried =
    previous?.status === PrismaEvidenceStatus.REJECTED
      ? previous.criterionAssessments.filter((a) => criterionIds.has(a.criterionId))
      : [];
  const carriedIds = new Set(carried.map((a) => a.criterionId));

  // Expected validation failures returned, not thrown (CLAUDE.md's "Error handling convention") —
  // GuidedEvidenceCapture's per-criterion render shape is exactly the kind of page this applies to.
  const captureIds = new Set(captures.map((c) => c.criterionId));
  if (captureIds.size !== captures.length) {
    return { ok: false, error: 'Each criterion can only be submitted once.' };
  }
  for (const capture of captures) {
    if (!criterionIds.has(capture.criterionId)) {
      return { ok: false, error: 'This criterion does not belong to this course.' };
    }
    if (carriedIds.has(capture.criterionId)) {
      return {
        ok: false,
        error: 'This criterion was already met — it carries forward automatically.',
      };
    }
    if (containsSsnPattern(capture.description)) {
      return { ok: false, error: 'Evidence notes cannot contain a Social Security Number.' };
    }
    const criterion = criterionById.get(capture.criterionId)!;
    const hasFile = Boolean(capture.file && capture.file.size > 0);
    if (criterion.photoRequired && !hasFile) {
      return { ok: false, error: 'A photo is required for one of this course’s criteria.' };
    }
    if (!hasFile && capture.description.trim().length === 0) {
      return { ok: false, error: 'Add a photo or a note for each criterion before submitting.' };
    }
  }
  for (const id of criterionIds) {
    if (!carriedIds.has(id) && !captureIds.has(id)) {
      return { ok: false, error: 'Submit evidence for every criterion that still needs it.' };
    }
  }

  const enrollment = await getOrCreateEnrollment(user.id, courseSlug);

  // Uploaded before any DB write, same reasoning as `submitEvidence` above.
  const uploaded: {
    criterionId: string;
    description: string;
    filePath?: string;
    fileName?: string;
  }[] = [];
  for (const capture of captures) {
    let filePath: string | undefined;
    let fileName: string | undefined;
    if (capture.file && capture.file.size > 0) {
      fileName = capture.file.name;
      filePath = `${user.id}/${enrollment.id}/${capture.criterionId}/${Date.now()}-${fileName}`;
      await uploadEvidenceFile(filePath, capture.file);
    }
    uploaded.push({
      criterionId: capture.criterionId,
      description: capture.description,
      filePath,
      fileName,
    });
  }

  await prisma.$transaction(async (tx) => {
    const submission = await tx.evidenceSubmission.create({
      data: { enrollmentId: enrollment.id, description: '', status: PrismaEvidenceStatus.PENDING },
    });
    await tx.criterionAssessment.createMany({
      data: [
        ...carried.map((a) => ({
          evidenceSubmissionId: submission.id,
          criterionId: a.criterionId,
          learnerFilePath: a.learnerFilePath,
          learnerFileName: a.learnerFileName,
          learnerDescription: a.learnerDescription,
          submittedAt: a.submittedAt,
          annotationData: a.annotationData ?? undefined,
          met: true,
          reviewerNote: a.reviewerNote,
          reviewedBy: a.reviewedBy,
          reviewedAt: a.reviewedAt,
          carriedForward: true,
        })),
        ...uploaded.map((u) => ({
          evidenceSubmissionId: submission.id,
          criterionId: u.criterionId,
          learnerFilePath: u.filePath,
          learnerFileName: u.fileName,
          learnerDescription: u.description || null,
          submittedAt: new Date(),
        })),
      ],
    });
  });

  revalidateLearnerViews(user.id, courseSlug);
  return { ok: true };
}

type AdminActor = Awaited<ReturnType<typeof requireAdmin>>;

/** Shared by `setEvidenceStatus`, `bulkApproveEvidence`, and `finalizeCriterionReview`
 * (src/lib/actions/criterionReview.ts) — the one place a Certificate is materialized or retracted,
 * so the gated-certification rule below applies no matter which caller approves a submission.
 * A course can only be certified once (Certificate.enrollmentId unique); a later flip back to
 * rejected retracts it. Does not revalidate or require admin itself; callers do.
 *
 * Gated certification (feature #7, docs/plans/phase-3-and-design-migration-kickoff.md Step 2):
 * approving is refused unless every AssessmentCriterion with `mandatoryForCertification: true` on
 * this course has a CriterionAssessment with `met: true` on the submission being approved. This
 * is enforced here rather than only in the new per-criterion screen so there is exactly one path
 * to a Certificate, not two — a course with no criteria at all has nothing to satisfy and approves
 * exactly as it did before this feature existed. */
/** Expected failures returned, not thrown — the same reasoning as every other function in this
 * file (CLAUDE.md's "Error handling convention"). This one matters even more than most: it's
 * shared by setEvidenceStatus, bulkApproveEvidence, and criterionReview.ts's
 * finalizeCriterionReview, called from /admin/reviews and the per-criterion review screen, both
 * rendering conditionally on evidence/criterion state. */
export async function applyEvidenceStatus(
  admin: AdminActor,
  learnerId: string,
  courseSlug: string,
  status: 'approved' | 'rejected',
  reviewerNote?: string,
): Promise<ProgressActionResult> {
  const enrollment = await prisma.enrollment.findFirstOrThrow({
    where: { learnerId, course: { slug: courseSlug } },
    include: {
      evidenceSubmissions: {
        orderBy: { submittedAt: 'desc' },
        take: 1,
        include: { criterionAssessments: { select: { criterionId: true, met: true } } },
      },
      course: {
        select: {
          title: true,
          assessmentCriteria: { select: { id: true, mandatoryForCertification: true } },
        },
      },
    },
  });
  const evidence = enrollment.evidenceSubmissions[0];
  if (!evidence) return { ok: false, error: 'No evidence submission to update.' };

  if (status === 'approved') {
    const mandatoryIds = enrollment.course.assessmentCriteria
      .filter((c) => c.mandatoryForCertification)
      .map((c) => c.id);
    const metIds = new Set(
      evidence.criterionAssessments.filter((a) => a.met === true).map((a) => a.criterionId),
    );
    const unmetCount = mandatoryIds.filter((id) => !metIds.has(id)).length;
    if (unmetCount > 0) {
      return {
        ok: false,
        error: `Cannot certify: ${unmetCount} mandatory criterion/criteria not yet marked Met. Use the per-criterion review screen.`,
      };
    }
  }

  const prismaStatus =
    status === 'approved' ? PrismaEvidenceStatus.APPROVED : PrismaEvidenceStatus.REJECTED;
  // Status update + certificate write/retract in one transaction (both are plain DB writes, no
  // uploads or fetches inside — CLAUDE.md's $transaction rule) so a certificate-side failure (e.g.
  // a stale duplicate code) can't leave the submission marked `approved` with no certificate, the
  // inconsistent state this used to produce.
  await prisma.$transaction(async (tx) => {
    await tx.evidenceSubmission.update({
      where: { id: evidence.id },
      data: {
        status: prismaStatus,
        statusUpdatedAt: new Date(),
        ...(reviewerNote !== undefined ? { reviewerNote } : {}),
      },
    });

    if (status === 'approved') {
      await tx.certificate.upsert({
        where: { enrollmentId: enrollment.id },
        update: { evidenceSubmissionId: evidence.id },
        create: {
          enrollmentId: enrollment.id,
          evidenceSubmissionId: evidence.id,
          certificateCode: buildCertificateCode(courseSlug, enrollment.id),
        },
      });
    } else {
      // Admin flipping an approved submission back to rejected retracts the certificate it earned.
      await tx.certificate.deleteMany({ where: { enrollmentId: enrollment.id } });
    }
  });

  await logAuditEvent({
    actor: admin,
    action: 'REVIEW_EVIDENCE',
    targetType: 'EvidenceSubmission',
    targetId: evidence.id,
    metadata: { status, learnerId, courseSlug },
  });

  // NOTIF-2 — the first real emitter. Highest-value notification in the product (a learner waiting
  // on assessment genuinely wants to know), and this is the single gate every approval/rejection
  // path already goes through (setEvidenceStatus, bulkApproveEvidence, finalizeCriterionReview), so
  // one call here covers all of them. Uses emitNotification, not createNotification — the acting
  // user is an admin (not a learner), so the role gate would actually pass either way here, but
  // emitNotification is still correct: this is a system-generated notification about an action
  // someone else took, not the admin creating their own notification.
  await emitNotification({
    userId: learnerId,
    type: 'EVIDENCE_REVIEWED',
    title: status === 'approved' ? 'Evidence approved' : 'Evidence needs another look',
    body:
      status === 'approved'
        ? `Your evidence for "${enrollment.course.title}" was approved.`
        : `Your evidence for "${enrollment.course.title}" needs another look${reviewerNote ? ` — ${reviewerNote}` : '.'}`,
    link: `/learner/courses/${courseSlug}`,
  });
  return { ok: true };
}

/** Admin-only evidence review (docs/product/PRODUCT_CONTEXT.md Section 5: a course completes only once
 * Admin verifies evidence). */
export async function setEvidenceStatus(
  learnerId: string,
  courseSlug: string,
  status: 'approved' | 'rejected',
): Promise<ProgressActionResult> {
  const admin = await requireAdmin();
  const result = await applyEvidenceStatus(admin, learnerId, courseSlug, status);
  if (!result.ok) return result;
  revalidateLearnerViews(learnerId, courseSlug);
  return { ok: true };
}

export type BulkApproveResult = {
  approved: number;
  /** Submissions that could not be approved, each with the reason — almost always feature #7's
   * gated-certification rule (a mandatory criterion not yet marked Met). */
  skipped: { learnerId: string; courseSlug: string; reason: string }[];
};

/** Reviewer Queue's "Bulk approve" (docs/plans/phase-3-and-design-migration-kickoff.md Step 2,
 * feature #6 / board ADM10-ReviewQueue) — approves every selected submission in one round trip
 * instead of one server-action call per row. Revalidates each distinct learner/course pair once,
 * not once per item.
 *
 * Collects per-item failures instead of throwing on the first one (feature #12): since feature #7
 * made `applyEvidenceStatus` refuse approval while a mandatory criterion is unmet, a single such
 * row in the selection used to abort the whole call — after some of the earlier rows had already
 * been approved and committed — and surfaced as the global error page, losing the queue. Now every
 * approvable row is approved and the caller is told which ones need per-criterion review. */
export async function bulkApproveEvidence(
  items: { learnerId: string; courseSlug: string }[],
): Promise<BulkApproveResult> {
  const admin = await requireAdmin();
  const result: BulkApproveResult = { approved: 0, skipped: [] };
  for (const { learnerId, courseSlug } of items) {
    // Still wrapped in try/catch, even though applyEvidenceStatus now returns expected failures
    // as a result — this also guards the genuinely unexpected case (e.g. findFirstOrThrow failing
    // for one stale item) from aborting the rest of the bulk operation, same as before.
    try {
      const itemResult = await applyEvidenceStatus(admin, learnerId, courseSlug, 'approved');
      if (itemResult.ok) {
        result.approved += 1;
      } else {
        result.skipped.push({ learnerId, courseSlug, reason: itemResult.error });
      }
    } catch (e) {
      result.skipped.push({
        learnerId,
        courseSlug,
        reason: e instanceof Error ? e.message : 'Could not be approved.',
      });
    }
  }
  for (const { learnerId, courseSlug } of items) {
    revalidateLearnerViews(learnerId, courseSlug);
  }
  return result;
}

/** Phase 3 rollout, Learner Course Evidence slice (`docs/plans/realtime-sync-architecture-kickoff.md`)
 * — the client-triggered refetch behind `/learner/courses/[courseId]/evidence`'s real-time
 * wrapper, invoked only on a matching Broadcast event, never by a UI action. Always resolves "the
 * signed-in learner's own data" from the session itself, same as `fetchWioaFundingDataForLearner`
 * — `courseSlug` only selects which course's evidence to look at, never whose. `criteria` (this
 * course's `AssessmentCriterion[]`) is deliberately not refetched here — it's static per course,
 * not part of this view's Event Ownership Matrix row (`EvidenceSubmission`/`CriterionAssessment`
 * only). */
export async function fetchEvidenceDataForLearner(courseSlug: string): Promise<{
  evidence: EvidenceSubmission | undefined;
  criterionVerdicts: CriterionVerdict[] | undefined;
  resubmission: ResubmissionContext | undefined;
}> {
  const user = await requireUser();
  const progress = await getCourseProgress(user.id, courseSlug);
  const [criterionReview, resubmission] = progress?.evidence
    ? await Promise.all([
        getCriterionReview(user.id, courseSlug),
        progress.evidence.status === 'rejected'
          ? getResubmissionContext(user.id, courseSlug)
          : undefined,
      ])
    : [undefined, undefined];
  return {
    evidence: progress?.evidence,
    criterionVerdicts: criterionReview?.criteria,
    resubmission,
  };
}

/** Realtime rollout, Batch 3 (`docs/plans/realtime-sync-architecture-kickoff.md`) — refetch path
 * for `/learner` (Home) and `/learner/my-learning`'s live-synced progress/unlock state. Mirrors
 * exactly what those pages' own server-side initial render already computes from
 * `src/lib/data/progress.ts`, so a client-triggered refetch stays on the same authorized data
 * path as the SSR one. */
export async function fetchLearnerProgressData(): Promise<{
  progressMap: Record<string, CourseProgress>;
  courseUnlocks: Record<string, CourseUnlockRecord>;
}> {
  const user = await requireUser();
  const [progressMap, courseUnlocks] = await Promise.all([
    getLearnerProgressMap(user.id),
    getCourseUnlocksForLearner(user.id),
  ]);
  return { progressMap, courseUnlocks };
}

/** Batch 6 (`docs/plans/realtime-sync-architecture-kickoff.md`) — refetch path for
 * `/learner/portfolio`, `/learner/certificates` and `/learner/profile`'s live-synced credentials.
 * Mirrors what those pages' own server-side initial render computes from
 * `src/lib/data/credentials.ts`/`src/lib/data/progress.ts`. `unlockedCourseSlugs` is only read by
 * Certificates, but it's cheap alongside the other two and lets all three pages share one query
 * key/action instead of three near-identical ones. */
export async function fetchLearnerCredentialsData(): Promise<{
  progressMap: Record<string, CourseProgress>;
  credentials: Credential[];
  unlockedCourseSlugs: string[];
}> {
  const user = await requireUser();
  const courses = await getAllCourses();
  const [progressMap, credentials, courseUnlocks] = await Promise.all([
    getLearnerProgressMap(user.id),
    getCredentialsForLearner(user.id, courses),
    getCourseUnlocksForLearner(user.id),
  ]);
  return { progressMap, credentials, unlockedCourseSlugs: Object.keys(courseUnlocks) };
}

/** Same batch extension, `/admin/learners` — the one piece of that roster that changes from
 * Enrollment/CourseUnlock writes. `learnerIds` is fixed at render time (roster membership itself
 * isn't in this batch's scope, only each listed learner's progress). */
export async function fetchLearnerRosterProgressData(
  learnerIds: string[],
): Promise<Record<string, Record<string, CourseProgress>>> {
  await requireAdmin();
  return getProgressByLearner(learnerIds);
}

/** Batch extension of the Realtime rollout, `/admin` (Dashboard) — mirrors exactly what that
 * page's own server-side initial render computes beyond the static roster/course catalog
 * (`src/app/admin/page.tsx`). Learner ids are fixed at render time, same as
 * `fetchLearnerRosterProgressData`. */
export async function fetchAdminDashboardLiveData(learnerIds: string[]): Promise<{
  progressByLearner: Record<string, Record<string, CourseProgress>>;
  fundingStatusByLearner: Record<string, LearnerFundingStatus>;
  upcomingAppointments: UpcomingAppointment[];
  fundedCaseCount: number;
}> {
  const admin = await requireAdmin();
  const viewer = { userId: admin.id, role: 'ADMIN' as const };
  const [progressByLearner, fundingStatusByLearner, upcomingAppointments, fundedCaseCount] =
    await Promise.all([
      getProgressByLearner(learnerIds),
      getFundingStatusForLearners(viewer, learnerIds),
      getUpcomingWioaAppointments(viewer),
      getFundedCaseCount(viewer),
    ]);
  return { progressByLearner, fundingStatusByLearner, upcomingAppointments, fundedCaseCount };
}

/** Batch extension of the Realtime rollout, `/admin/learners/[learnerId]` — mirrors exactly what
 * that page's own server-side initial render computes from live-changing tables
 * (`src/app/admin/learners/[learnerId]/page.tsx`): course catalog/criteria counts are refetched
 * too (cheap, static) only because `currentCourse` has to be re-derived from live progress the
 * same way the page does, not because the catalog itself is expected to change from a Broadcast
 * event. Cohort membership, credentials and the learner's own auth record stay the page's static
 * server render — this batch's scope is progress/evidence/WIOA, same as the Dashboard/Review
 * Queue actions above. */
export async function fetchAdminLearnerDetailLiveData(learnerId: string): Promise<{
  progress: Record<string, CourseProgress>;
  courseUnlocks: Record<string, CourseUnlockRecord>;
  fundingStatus: LearnerFundingStatus;
  wioaCases: WioaCaseRecord[];
  learnerProfile: LearnerProfile | null;
  currentCourse: AdminCourse | null;
  currentCourseCriteriaReview: Awaited<ReturnType<typeof getCriterionReview>> | undefined;
  handsOnAttendance: HandsOnAttendanceRow[];
}> {
  const admin = await requireAdmin();
  const viewer = { userId: admin.id, role: 'ADMIN' as const };

  const [
    courses,
    progress,
    courseUnlocks,
    criteriaCounts,
    fundingStatusByLearner,
    wioaCases,
    profile,
  ] = await Promise.all([
    getAllCourses(),
    getLearnerProgressMap(learnerId),
    getCourseUnlocksForLearner(learnerId),
    getCriteriaCountsByCourseSlug(),
    getFundingStatusForLearners(viewer, [learnerId]),
    getWioaCasesForLearner(viewer, learnerId),
    getLearnerProfile(viewer, learnerId),
  ]);

  const enrolledCourses = courses.filter((c) => progress[c.id]?.enrolled);
  const currentCourse =
    enrolledCourses.find((c) => getCourseStatus(c, progress[c.id]) !== 'verified') ??
    enrolledCourses[0] ??
    null;
  const currentCourseCriteriaReview =
    currentCourse && (criteriaCounts[currentCourse.id] ?? 0) > 0
      ? await getCriterionReview(learnerId, currentCourse.id)
      : undefined;
  const handsOnAttendance = currentCourse
    ? await getHandsOnAttendanceForCourse(learnerId, currentCourse.id)
    : [];

  return {
    progress,
    courseUnlocks,
    fundingStatus: fundingStatusByLearner[learnerId] ?? 'self_pay',
    wioaCases,
    learnerProfile: profile,
    currentCourse,
    currentCourseCriteriaReview,
    handsOnAttendance,
  };
}
