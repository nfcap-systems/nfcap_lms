import { prisma } from '@/lib/prisma';
import { EvidenceStatus as PrismaEvidenceStatus } from '@/generated/prisma/enums';
import { logAuditEvent } from '@/lib/actions/audit';
import type { requireAdmin } from '@/lib/actions/guard';
import type { ProgressActionResult } from '@/lib/actions/progress';
import { emitNotification } from '@/lib/notifications/emit';

// Not a 'use server' file on purpose: it trusts its caller to have checked for admin.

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
