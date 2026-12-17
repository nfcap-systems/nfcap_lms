'use server';

import { revalidatePath, updateTag } from 'next/cache';
import type { User } from '@supabase/supabase-js';
import { prisma } from '@/lib/prisma';
import type {
  WioaEligibilityStatus,
  WioaFundingStatus,
  AppointmentType,
  WioaDocumentStatus,
} from '@/generated/prisma/enums';
import { requireUser, requireCoordinator, requirePartnerStaff } from './guard';
import { getRole } from '@/lib/supabase/server';
import { matchWorkforceOffice } from '@/lib/wioa/matching';
import { filterApplicableRequirements } from '@/lib/wioa/documents';
import {
  nextEligibilityStatusOptions,
  nextFundingStatusOptions,
  getFundingSequencingBlockReason,
  getFundingStatusBlockReason,
  ORIENTATION_ATTENDED_OUTCOMES,
  WIOA_STATUS_LABEL,
} from '@/lib/wioa/status';
import { uploadWioaDocumentFile, getWioaDocumentSignedUrl } from '@/lib/supabase/wioa-storage';
import { logAuditEvent } from './audit';
import { containsSsnPattern } from '@/lib/pii';
import { enforceRateLimit } from '@/lib/rate-limit';
import { emitNotification } from '@/lib/notifications/emit';
import { withRlsContext } from '@/lib/db/rls';
import type { PrismaClient } from '@/generated/prisma/client';
import { getLearnerById, getPartnerStaffRoster } from '@/lib/data/learners';
import {
  getWioaCaseDetail,
  getWioaCases,
  getWioaCasesForLearner,
  getWioaCourseFundingForLearner,
  getWioaCommunications,
  getStalledCases,
  getWioaReportingSummary,
  type WioaCaseDetail,
  type WioaCaseRecord,
  type WioaCaseSummary,
  type WioaCourseFundingRecord,
  type WioaCommunicationRecord,
  type StalledCase,
  type WioaReportingSummary,
} from '@/lib/data/wioa';
import { getCoursePathwayList } from '@/lib/data/courses';
import { getProgressByLearner } from '@/lib/data/progress';
import { getCohortMembershipsForLearners } from '@/lib/data/cohorts';
import { sendEmail } from '@/lib/email';
import { effectiveUploadLimit } from '@/lib/wioa/constants';
import type { PartnerRosterRow } from '@/components/wioa/PartnerRosterView';

/** Master-case-level authorization for staff actions on eligibility data (documents, status,
 * appointments, assignment) — Coordinator for any case, Partner Staff only for their assigned
 * cases. Deliberately stays on the plain `prisma` client rather than `withRlsContext`
 * (docs/build/PHASE_1_PROGRESS.md) — this lookup's only job is deciding access, not returning
 * data to the caller; `tests/unit/wioa-status.test.ts` pins the exact "Not your assigned case."
 * message. Every actual data read/write below this check uses `withRlsContext`, so RLS still
 * backs the real security boundary even though this one gate read doesn't. */
async function requireMasterCaseAccess(masterCaseId: string): Promise<User> {
  const user = await requireUser();
  const role = getRole(user);
  if (role === 'WIOA_COORDINATOR') return user;
  if (role === 'PARTNER_STAFF') {
    const masterCase = await prisma.wioaCase.findUniqueOrThrow({ where: { id: masterCaseId } });
    if (masterCase.assignedPartnerStaffId !== user.id) {
      throw new Error('Not your assigned case.');
    }
    return user;
  }
  throw new Error('Coordinator or Partner Staff access required.');
}

/** Same as `requireMasterCaseAccess`, resolved from a course-case id (funding-stage actions are
 * keyed by course-case, but assignment lives on the master). */
async function requireCourseCaseAccess(courseCaseId: string): Promise<User> {
  const courseCase = await prisma.wioaCourseCase.findUniqueOrThrow({
    where: { id: courseCaseId },
    select: { masterCaseId: true },
  });
  return requireMasterCaseAccess(courseCase.masterCaseId);
}

function orNull(value: FormDataEntryValue | null): string | null {
  const str = String(value ?? '').trim();
  return str.length > 0 ? str : null;
}

/** Lets an existing account (signed up before this module existed, or one that skipped the
 * WIOA section at signup) enter matching details later from the Funding page — the plan's
 * "editable later from Profile or the Funding area" note (WIOA_INTEGRATION_PLAN.md Section 5). */
/** Spec Section 8 (page 5): "Age 18+" is a profile validation rule, not a document — checked here
 * since this is the one write path for dateOfBirth (docs/plans/wioa-spec-alignment-kickoff.md
 * #3). Blocks the save rather than a soft warning — WIOA apprenticeship funding genuinely
 * requires the applicant to be 18+, so letting an under-18 profile save and only flagging it later
 * would let the whole outreach/eligibility flow start on a profile that can never actually
 * qualify. */
/** Returns the problem instead of throwing — this is the one write path for dateOfBirth, called
 * from /learner/funding (AddressCapture), a page whose render shape varies with case data. A
 * thrown error here hits the same CLAUDE.local.md #11 swallow-into-"Minified React error #441"
 * failure mode as the rest of this file's expected-validation throws. */
function age18PlusError(dateOfBirth: string): string | null {
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return 'Enter a valid date of birth.';
  const eighteenthBirthday = new Date(dob);
  eighteenthBirthday.setFullYear(dob.getFullYear() + 18);
  if (eighteenthBirthday.getTime() > Date.now()) {
    return 'You must be at least 18 years old to start the WIOA eligibility process.';
  }
  return null;
}

export async function updateWioaProfile(formData: FormData): Promise<WioaActionResult> {
  const user = await requireUser();
  const dateOfBirth = String(formData.get('dateOfBirth') ?? '');
  if (dateOfBirth) {
    const error = age18PlusError(dateOfBirth);
    if (error) return { ok: false, error };
  }

  // RLS-scoped (docs/build/PHASE_1_DB_ACCESS_DECISION.md) — always the caller's own profile.
  await withRlsContext({ userId: user.id, role: getRole(user) ?? 'LEARNER' }, (tx) =>
    tx.learnerProfile.upsert({
      where: { learnerId: user.id },
      create: {
        learnerId: user.id,
        fundingSource: 'WIOA_PENDING',
        streetAddress: orNull(formData.get('streetAddress')),
        city: orNull(formData.get('city')),
        state: orNull(formData.get('state')),
        zip: orNull(formData.get('zip')),
        preferredLanguage: orNull(formData.get('preferredLanguage')),
        employmentStatus: orNull(formData.get('employmentStatus')),
        unemploymentInsuranceStatus: orNull(formData.get('unemploymentInsuranceStatus')),
        trainingApprenticeshipInterest: orNull(formData.get('trainingApprenticeshipInterest')),
        mobilePhone: orNull(formData.get('mobilePhone')),
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      },
      update: {
        fundingSource: 'WIOA_PENDING',
        streetAddress: orNull(formData.get('streetAddress')),
        city: orNull(formData.get('city')),
        state: orNull(formData.get('state')),
        zip: orNull(formData.get('zip')),
        preferredLanguage: orNull(formData.get('preferredLanguage')),
        employmentStatus: orNull(formData.get('employmentStatus')),
        unemploymentInsuranceStatus: orNull(formData.get('unemploymentInsuranceStatus')),
        trainingApprenticeshipInterest: orNull(formData.get('trainingApprenticeshipInterest')),
        mobilePhone: orNull(formData.get('mobilePhone')),
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      },
    }),
  );

  revalidatePath('/learner/funding');
  return { ok: true };
}

/** Creates the master case's eligibility document checklist — one WioaDocument (MISSING) per
 * requirement scoped to the matched board, skipping the EDD Award Letter unless the learner's
 * profile indicates recent UI activity. Takes the caller's RLS transaction client. */
async function createCaseDocumentChecklist(
  tx: PrismaClient,
  masterCaseId: string,
  workforceBoardId: string,
  unemploymentInsuranceStatus: string | null,
): Promise<void> {
  const requirements = await tx.wioaDocumentRequirement.findMany({
    // Excludes Q9e ad-hoc requirements from a prior case on this board
    // (docs/plans/wioa-spec-alignment-kickoff.md #9) — a one-off ask doesn't carry forward.
    where: { workforceBoardId, adHoc: false },
  });
  const applicable = filterApplicableRequirements(requirements, unemploymentInsuranceStatus);
  if (applicable.length === 0) return;

  await tx.wioaDocument.createMany({
    data: applicable.map((r) => ({
      masterCaseId,
      requirementId: r.id,
      status: 'MISSING' as const,
    })),
  });
}

/** Confirm-send action for the WIOA outreach email (spec Section 3 steps 3-6; WIOA_INTEGRATION_
 * PLAN.md Section 6/11) — generates, lets the student edit, then sends and logs. First send ever
 * for a learner creates their master WioaCase (docs/plans/wioa-spec-alignment-kickoff.md #1, full
 * split — eligibility is course-less, matching the spec's registration -> match -> outreach flow
 * with no course selection involved), matches a workforce board/AJCC/contact, and generates that
 * board's document checklist. A second send against an already-open case just logs another
 * communication row against it. */
export async function sendWioaOutreach(
  contactId: string | null,
  recipient: string,
  subject: string,
  body: string,
): Promise<WioaActionResult> {
  const user = await requireUser();
  const role = getRole(user) ?? 'LEARNER';

  let createdMasterCase = false;
  const masterCaseId = await withRlsContext({ userId: user.id, role }, async (tx) => {
    let masterCase = await tx.wioaCase.findUnique({ where: { learnerId: user.id } });

    if (!masterCase) {
      createdMasterCase = true;
      const profile = await tx.learnerProfile.findUnique({ where: { learnerId: user.id } });
      const match = profile?.zip ? await matchWorkforceOffice(profile.zip, profile.city) : null;

      // Status starts at WORKFORCE_BOARD_MATCHED, not INITIAL_CONTACT_SENT — the send below can
      // still fail, and this case must not claim contact was made until it actually was. Found
      // 2026-12-01: a failed send (e.g. a seed contact's fake @example.gov address) still left the
      // case saying "Initial Contact Sent" / stepper stage 3 complete, directly contradicting the
      // "Failed" badge in its own Outreach log. Advanced to INITIAL_CONTACT_SENT below, only once
      // the send actually succeeds.
      masterCase = await tx.wioaCase.create({
        data: {
          learnerId: user.id,
          workforceBoardId: match?.board.id,
          ajccCenterId: match?.ajcc?.id,
          contactId: match?.contact?.id ?? contactId ?? undefined,
          status: 'WORKFORCE_BOARD_MATCHED',
        },
      });

      await tx.wioaStatusHistory.create({
        data: {
          masterCaseId: masterCase.id,
          status: 'WORKFORCE_BOARD_MATCHED',
          changedBy: user.id,
        },
      });

      if (masterCase.workforceBoardId) {
        await createCaseDocumentChecklist(
          tx,
          masterCase.id,
          masterCase.workforceBoardId,
          profile?.unemploymentInsuranceStatus ?? null,
        );
      }
    }

    return masterCase.id;
  });

  // Sent outside the RLS transaction (CLAUDE.md performance conventions — never hold a pooler
  // slot across a network call). replyTo is the learner's own address, not NFCAP's sending
  // address, so a reply from the workforce board reaches the student directly.
  //
  // Spec Section 19: "Every outgoing email must be logged with recipient, timestamp, and status"
  // (docs/plans/wioa-spec-alignment-kickoff.md #7) — a failed send now gets its own logged row
  // instead of vanishing (this session's earlier deliverability fix made failures silent by only
  // ever writing a row after success; that regression is what this closes).
  let failureReason: string | null = null;
  let messageId: string | null = null;
  try {
    const result = await sendEmail({ to: recipient, subject, html: body, replyTo: user.email });
    messageId = result.id;
  } catch (err) {
    failureReason = err instanceof Error ? err.message : 'Unknown error';
  }

  await withRlsContext({ userId: user.id, role }, async (tx) => {
    await tx.wioaCommunication.create({
      data: {
        learnerId: user.id,
        masterCaseId,
        contactId: contactId ?? undefined,
        channel: 'EMAIL',
        recipient,
        subject,
        body,
        status: failureReason ? 'FAILED' : 'SENT',
        failureReason,
        externalMessageId: messageId,
      },
    });

    // Only advance to INITIAL_CONTACT_SENT once a send actually succeeds, and only if the case
    // hasn't already moved further along (e.g. a retry after staff already advanced it).
    if (!failureReason) {
      const current = await tx.wioaCase.findUniqueOrThrow({
        where: { id: masterCaseId },
        select: { status: true },
      });
      if (current.status === 'REGISTERED' || current.status === 'WORKFORCE_BOARD_MATCHED') {
        await tx.wioaCase.update({
          where: { id: masterCaseId },
          data: { status: 'INITIAL_CONTACT_SENT' },
        });
        await tx.wioaStatusHistory.create({
          data: { masterCaseId, status: 'INITIAL_CONTACT_SENT', changedBy: user.id },
        });
      }
    }
  });

  // A new master case moves this learner from 'self_pay' into the Admin Dashboard/Learners
  // roster's 'pending' bucket — src/lib/data/wioa.ts's getFundingStatusForLearners() (cacheTag
  // 'wioa-funding-status'). Only invalidate when a case was actually created; a repeat outreach
  // on an existing case changes no bucket.
  if (createdMasterCase) updateTag('wioa-funding-status');

  revalidatePath('/learner/funding');

  if (failureReason) {
    // Expected failure (email delivery), not thrown — /learner/funding's component tree varies
    // with case/requirements state (CLAUDE.md's "Error handling convention", CLAUDE.local.md #11:
    // a thrown error here can get swallowed into a generic "Minified React error #441" under
    // cacheComponents instead of reaching the learner). The communication row above already
    // records the failure either way.
    return { ok: false, error: 'Could not send this email. Please try again.' };
  }
  return { ok: true };
}

/** Learner picks a course to request WIOA funding for, once they're WIOA Eligible (spec Section 3
 * step 10 — "Once eligible, track the ETPL apprenticeship training funding request"). Creates the
 * WioaCourseCase/funding record; the eligibility side (master case) is untouched. */
export async function requestCourseFunding(courseSlug: string): Promise<WioaActionResult> {
  const user = await requireUser();
  const role = getRole(user) ?? 'LEARNER';
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { id: true },
  });

  // Expected validation failures returned, not thrown — same reasoning as the rest of this file's
  // WioaActionResult conversions (/learner/funding's render shape varies with case data).
  const error = await withRlsContext({ userId: user.id, role }, async (tx) => {
    const masterCase = await tx.wioaCase.findUnique({ where: { learnerId: user.id } });
    if (!masterCase) {
      return 'Start the WIOA eligibility process before requesting course funding.';
    }
    if (masterCase.status !== 'WIOA_ELIGIBLE') {
      return 'You must be WIOA Eligible before requesting funding for a course.';
    }

    const existing = await tx.wioaCourseCase.findFirst({
      where: { learnerId: user.id, courseId: course.id, closedAt: null },
    });
    if (existing) return null;

    const courseCase = await tx.wioaCourseCase.create({
      data: { learnerId: user.id, courseId: course.id, masterCaseId: masterCase.id },
    });
    await tx.wioaFundingStatusHistory.create({
      data: {
        courseCaseId: courseCase.id,
        status: 'ETPL_TRAINING_REQUESTED',
        changedBy: user.id,
      },
    });
    return null;
  });
  if (error) return { ok: false, error };

  // Creates a WioaCourseCase row — scanned by getFundingStatusForLearners() (cacheTag
  // 'wioa-funding-status') even though its initial ETPL_TRAINING_REQUESTED status doesn't move
  // the learner into the 'funded' bucket yet; invalidate for consistency with every other mutator
  // of this table.
  updateTag('wioa-funding-status');
  revalidatePath('/learner/funding');
  return { ok: true };
}

/** Learner document upload (spec Section 9), against the master case's eligibility checklist.
 * Verifies the document belongs to the caller before touching Storage or the DB — a server action
 * can be invoked directly, so ownership can't be assumed from what the UI shows.
 *
 * Expected failures (the upload cap, the rate limit) are returned as `WioaActionResult`, not
 * thrown — same reasoning as `advanceWioaEligibilityStatus`/`updateWioaFunding` (CLAUDE.md's
 * "Error handling convention", CLAUDE.local.md #11): /learner/funding's DocumentCard rendering is
 * conditional on `doc.status`, so a thrown error here is exactly the shape of page that can
 * swallow it into a generic "Minified React error #441" and never reach the learner. The
 * ownership check stays a `throw` — it runs before any of that conditional rendering is reached
 * for this document, and should hit the error boundary like a real access-control failure. */
export async function uploadWioaDocument(
  documentId: string,
  file: File,
): Promise<WioaActionResult> {
  const user = await requireUser();
  try {
    await enforceRateLimit(user.id, 'wioa-document-upload', 20, 15 * 60 * 1000);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Too many attempts.' };
  }

  // Ownership-check read only, same deliberate trade-off as requireMasterCaseAccess above —
  // stays on the plain `prisma` client so a non-owner gets this function's explicit "Not your
  // document." instead of a generic not-found from RLS. The writes below use `withRlsContext`.
  const doc = await prisma.wioaDocument.findUniqueOrThrow({
    where: { id: documentId },
    include: { masterCase: true },
  });
  // SAFE-THROW: genuine access control (ownership check), runs before any conditional rendering —
  // same reasoning as a requireX guard, just not using that naming convention.
  if (doc.masterCase.learnerId !== user.id) {
    throw new Error('Not your document.');
  }

  // Total uploads so far = archived versions + the current live file, if any. Checked before
  // touching Storage so a learner who's hit the cap gets a clean error instead of an orphaned
  // upload. Same plain-`prisma` gating-read trade-off as the ownership check above.
  const priorVersionCount = await prisma.wioaDocumentVersion.count({ where: { documentId } });
  const totalUploads = priorVersionCount + (doc.uploadedAt ? 1 : 0);
  if (totalUploads >= effectiveUploadLimit(doc.uploadLimitOverride)) {
    // Nobody had ever confirmed this cap fires in production (CAP-5), and nothing recorded it
    // when it did — logged before returning so the refusal has an audit trail even though the
    // learner-facing copy (CAP-1) deliberately doesn't mention the cap itself.
    await logAuditEvent({
      actor: user,
      action: 'WIOA_DOCUMENT_UPLOAD_CAP_REACHED',
      targetType: 'WioaDocument',
      targetId: documentId,
      metadata: { masterCaseId: doc.masterCaseId, requirementId: doc.requirementId, totalUploads },
    });
    return {
      ok: false,
      error:
        "Let's get your case manager to look at this one — message them and they'll help you upload a new file.",
    };
  }

  // Each upload gets its own storage object — never overwritten or deleted — so a superseded
  // file (e.g. one later rejected) stays retrievable via its WioaDocumentVersion snapshot below.
  // Uploaded before the RLS transaction opens (CLAUDE.md performance conventions — never hold a
  // pooler slot across a Storage call).
  const path = `${user.id}/${doc.masterCaseId}/${doc.requirementId}/${Date.now()}-${file.name}`;
  await uploadWioaDocumentFile(path, file);

  const role = getRole(user) ?? 'LEARNER';
  await withRlsContext({ userId: user.id, role }, async (tx) => {
    // Archive the file this upload replaces (if any) before overwriting the row that pointed to
    // it, so its status/review outcome at time of replacement is preserved for the audit history.
    if (doc.storagePath && doc.fileName && doc.uploadedAt) {
      await tx.wioaDocumentVersion.create({
        data: {
          documentId: doc.id,
          fileName: doc.fileName,
          storagePath: doc.storagePath,
          uploadedAt: doc.uploadedAt,
          status: doc.status,
          reviewedBy: doc.reviewedBy,
          reviewedAt: doc.reviewedAt,
          rejectionReason: doc.rejectionReason,
        },
      });
    }

    await tx.wioaDocument.update({
      where: { id: documentId },
      data: {
        fileName: file.name,
        storagePath: path,
        status: 'UPLOADED',
        uploadedAt: new Date(),
        // A fresh upload clears any prior rejection — the resubmission is a new review, not a
        // continuation of the rejected one (spec Section 9 — "allow re-upload when rejected").
        rejectionReason: null,
        reviewedAt: null,
        reviewedBy: null,
      },
    });

    // Spec Section 9: "When all applicable documents are uploaded, change the case from
    // Documents Pending to Documents Submitted." Learner-triggered, the one exception to "every
    // transition is staff-driven". Folded into this same transaction, closing a race where a
    // concurrent upload of the last remaining document could double-fire this transition.
    if (doc.masterCase.status === 'DOCUMENTS_PENDING') {
      const remaining = await tx.wioaDocument.count({
        where: { masterCaseId: doc.masterCaseId, status: 'MISSING' },
      });
      if (remaining === 0) {
        await tx.wioaCase.update({
          where: { id: doc.masterCaseId },
          data: { status: 'DOCUMENTS_SUBMITTED' },
        });
        await tx.wioaStatusHistory.create({
          data: {
            masterCaseId: doc.masterCaseId,
            status: 'DOCUMENTS_SUBMITTED',
            changedBy: user.id,
          },
        });
      }
    }
  });

  // Spec Section 10: "Audit logs for view, download, upload, verification, and deletion events."
  // View/verify were already logged; upload wasn't (docs/plans/wioa-spec-alignment-kickoff.md
  // #4). Logged after the transaction commits, same ordering as every other audit call in this
  // file.
  await logAuditEvent({
    actor: user,
    action: 'UPLOAD_WIOA_DOCUMENT',
    targetType: 'WioaDocument',
    targetId: documentId,
  });

  revalidatePath('/learner/funding');
  return { ok: true };
}

/** Lets a learner clear a mistaken upload back to MISSING without immediately picking a
 * replacement — the delete half of "remove that and add another" (the upload itself already
 * covered the "add another" half). Archives the file being cleared as a `WioaDocumentVersion`
 * first, same as `uploadWioaDocument`'s replace path, so nothing is actually lost — this is a
 * status reset, not a deletion of the audit trail (CLAUDE.local.md #8). ACCEPTED is refused: once
 * staff has accepted a document, clearing it is a staff decision (the existing resubmission flow),
 * not a learner self-service one. */
export async function deleteWioaDocumentFile(documentId: string): Promise<WioaActionResult> {
  const user = await requireUser();
  const doc = await prisma.wioaDocument.findUniqueOrThrow({
    where: { id: documentId },
    include: { masterCase: true },
  });
  // SAFE-THROW: genuine access control (ownership check), same reasoning as uploadWioaDocument.
  if (doc.masterCase.learnerId !== user.id) {
    throw new Error('Not your document.');
  }
  // Expected validation, returned not thrown — same page/convention as the rest of this file.
  if (doc.status === 'ACCEPTED' || doc.status === 'NOT_APPLICABLE') {
    return { ok: false, error: 'This document has already been reviewed and can’t be removed.' };
  }
  if (!doc.storagePath || !doc.fileName || !doc.uploadedAt) {
    return { ok: false, error: 'No file to remove.' };
  }

  const role = getRole(user) ?? 'LEARNER';
  await withRlsContext({ userId: user.id, role }, async (tx) => {
    await tx.wioaDocumentVersion.create({
      data: {
        documentId: doc.id,
        fileName: doc.fileName!,
        storagePath: doc.storagePath!,
        uploadedAt: doc.uploadedAt!,
        status: doc.status,
        reviewedBy: doc.reviewedBy,
        reviewedAt: doc.reviewedAt,
        rejectionReason: doc.rejectionReason,
      },
    });
    await tx.wioaDocument.update({
      where: { id: documentId },
      data: {
        fileName: null,
        storagePath: null,
        status: 'MISSING',
        uploadedAt: null,
        rejectionReason: null,
        reviewedAt: null,
        reviewedBy: null,
      },
    });
  });

  await logAuditEvent({
    actor: user,
    action: 'DELETE_WIOA_DOCUMENT_FILE',
    targetType: 'WioaDocument',
    targetId: documentId,
  });

  revalidatePath('/learner/funding');
  return { ok: true };
}

/** CAP-4 — "Allow another upload". Staff action for a document that has hit
 * `MAX_UPLOADS_PER_DOCUMENT`: raises `uploadLimitOverride` to exactly one past the learner's
 * current total, so they can resubmit once more without the cap immediately re-triggering on the
 * very next attempt. Deliberately not a reset of the version count — `WioaDocumentVersion` rows
 * are the audit trail this whole feature exists to protect (CLAUDE.local.md #8); nothing here
 * deletes or renumbers them, it only moves the ceiling. Not an "override"/"reset limit" in the
 * learner-facing or staff-facing copy, per Decision 3
 * (docs/plans/notifications-and-upload-cap-kickoff.md) — it reads as ordinary capability. */
export async function allowAnotherWioaDocumentUpload(
  documentId: string,
): Promise<WioaActionResult> {
  const doc = await prisma.wioaDocument.findUniqueOrThrow({ where: { id: documentId } });
  const staff = await requireMasterCaseAccess(doc.masterCaseId);

  const role = getRole(staff) ?? '';
  return withRlsContext({ userId: staff.id, role }, async (tx) => {
    const priorVersionCount = await tx.wioaDocumentVersion.count({ where: { documentId } });
    const totalUploads = priorVersionCount + (doc.uploadedAt ? 1 : 0);
    const currentLimit = effectiveUploadLimit(doc.uploadLimitOverride);
    if (totalUploads < currentLimit) {
      return { ok: false, error: 'This document has not reached its upload limit yet.' };
    }

    await tx.wioaDocument.update({
      where: { id: documentId },
      data: { uploadLimitOverride: totalUploads + 1 },
    });

    await logAuditEvent({
      actor: staff,
      action: 'WIOA_DOCUMENT_UPLOAD_LIMIT_RAISED',
      targetType: 'WioaDocument',
      targetId: documentId,
      metadata: { masterCaseId: doc.masterCaseId, previousLimit: currentLimit, totalUploads },
    });

    revalidatePath(`/coordinator/${doc.masterCaseId}`);
    revalidatePath(`/partner/${doc.masterCaseId}`);
    return { ok: true };
  });
}

/** Short-lived signed URL for staff to view an uploaded document (WIOA_INTEGRATION_PLAN.md
 * Section 10 — never a public URL). Gated by requireMasterCaseAccess since the storage path alone
 * carries no access control. */
export async function getWioaDocumentUrl(documentId: string): Promise<string> {
  // Ownership-check read on the plain client, same trade-off as requireMasterCaseAccess above.
  const doc = await prisma.wioaDocument.findUniqueOrThrow({ where: { id: documentId } });
  const staff = await requireMasterCaseAccess(doc.masterCaseId);
  // Re-read through RLS now that access is confirmed, so the storage path actually returned to
  // the caller comes from the RLS-gated client rather than the bypass read above (which exists
  // only to learn the case id for requireMasterCaseAccess).
  const rlsDoc = await withRlsContext({ userId: staff.id, role: getRole(staff) ?? '' }, (tx) =>
    tx.wioaDocument.findUniqueOrThrow({ where: { id: documentId } }),
  );
  // SAFE-THROW: not a validation/business-rule failure on a page's main render path — this is a
  // one-off data fetch (open-the-file-in-a-new-tab), called from a click handler with its own
  // try/catch at the call site, not rendered conditionally into the page itself.
  if (!rlsDoc.storagePath) throw new Error('No file uploaded for this document.');
  await logAuditEvent({
    actor: staff,
    action: 'VIEW_FUNDING_DOCUMENT',
    targetType: 'WioaDocument',
    targetId: documentId,
  });
  return getWioaDocumentSignedUrl(rlsDoc.storagePath);
}

export type WioaDocumentVersionRecord = {
  id: string;
  fileName: string;
  uploadedAt: Date;
  status: WioaDocumentStatus;
  rejectionReason: string | null;
};

/** Past uploads for one document requirement, most recent first — the file currently on the
 * WioaDocument row is not included (it's shown separately, not as "history"). */
export async function getWioaDocumentVersions(
  documentId: string,
): Promise<WioaDocumentVersionRecord[]> {
  const doc = await prisma.wioaDocument.findUniqueOrThrow({ where: { id: documentId } });
  const staff = await requireMasterCaseAccess(doc.masterCaseId);

  const versions = await withRlsContext({ userId: staff.id, role: getRole(staff) ?? '' }, (tx) =>
    tx.wioaDocumentVersion.findMany({
      where: { documentId },
      orderBy: { uploadedAt: 'desc' },
    }),
  );
  return versions.map((v) => ({
    id: v.id,
    fileName: v.fileName,
    uploadedAt: v.uploadedAt,
    status: v.status as WioaDocumentVersionRecord['status'],
    rejectionReason: v.rejectionReason,
  }));
}

/** Short-lived signed URL for a specific past version, gated the same way as the current file. */
export async function getWioaDocumentVersionUrl(versionId: string): Promise<string> {
  const version = await prisma.wioaDocumentVersion.findUniqueOrThrow({
    where: { id: versionId },
    include: { document: true },
  });
  const staff = await requireMasterCaseAccess(version.document.masterCaseId);
  const rlsVersion = await withRlsContext({ userId: staff.id, role: getRole(staff) ?? '' }, (tx) =>
    tx.wioaDocumentVersion.findUniqueOrThrow({ where: { id: versionId } }),
  );
  return getWioaDocumentSignedUrl(rlsVersion.storagePath);
}

/** CAP-6 — learner-visible upload history. Same shape and ownership-check pattern as
 * `uploadWioaDocument`'s gating read: a server action can be invoked directly, so ownership can't
 * be assumed from what the UI shows. Deliberately a separate function from the staff
 * `getWioaDocumentVersions` above rather than branching role logic inside it — the access rule is
 * different (own document vs. assigned/any case), not just a wider version of the same check. */
export async function getWioaDocumentVersionsForLearner(
  documentId: string,
): Promise<WioaDocumentVersionRecord[]> {
  const user = await requireUser();
  const doc = await prisma.wioaDocument.findUniqueOrThrow({
    where: { id: documentId },
    include: { masterCase: true },
  });
  // SAFE-THROW: genuine access control (ownership check), runs before any conditional rendering —
  // same reasoning as a requireX guard, just not using that naming convention.
  if (doc.masterCase.learnerId !== user.id) {
    throw new Error('Not your document.');
  }

  const versions = await withRlsContext(
    { userId: user.id, role: getRole(user) ?? 'LEARNER' },
    (tx) =>
      tx.wioaDocumentVersion.findMany({
        where: { documentId },
        orderBy: { uploadedAt: 'desc' },
      }),
  );
  return versions.map((v) => ({
    id: v.id,
    fileName: v.fileName,
    uploadedAt: v.uploadedAt,
    status: v.status as WioaDocumentVersionRecord['status'],
    rejectionReason: v.rejectionReason,
  }));
}

/** Short-lived signed URL for the learner's own currently-live file — the "View" counterpart to
 * `getWioaDocumentVersionUrlForLearner` below, which only covers past versions. Ownership-gated
 * the same way as that function, not staff access (`getWioaDocumentUrl` above is staff-only). */
export async function getWioaDocumentUrlForLearner(documentId: string): Promise<string> {
  const user = await requireUser();
  const doc = await prisma.wioaDocument.findUniqueOrThrow({
    where: { id: documentId },
    include: { masterCase: true },
  });
  // SAFE-THROW: genuine access control (ownership check), same reasoning as above.
  if (doc.masterCase.learnerId !== user.id) {
    throw new Error('Not your document.');
  }
  const rlsDoc = await withRlsContext({ userId: user.id, role: getRole(user) ?? 'LEARNER' }, (tx) =>
    tx.wioaDocument.findUniqueOrThrow({ where: { id: documentId } }),
  );
  // SAFE-THROW: one-off data fetch from a click handler with its own try/catch, not rendered
  // conditionally into the page itself — same reasoning as `getWioaDocumentUrl` above.
  if (!rlsDoc.storagePath) throw new Error('No file uploaded for this document.');
  return getWioaDocumentSignedUrl(rlsDoc.storagePath);
}

/** CAP-6 — short-lived signed URL for one of the learner's own past versions, gated the same way
 * as the current file (`getWioaDocumentUrl`'s ownership check, not staff access). */
export async function getWioaDocumentVersionUrlForLearner(versionId: string): Promise<string> {
  const user = await requireUser();
  const version = await prisma.wioaDocumentVersion.findUniqueOrThrow({
    where: { id: versionId },
    include: { document: { include: { masterCase: true } } },
  });
  // SAFE-THROW: genuine access control (ownership check), same reasoning as above.
  if (version.document.masterCase.learnerId !== user.id) {
    throw new Error('Not your document.');
  }
  const rlsVersion = await withRlsContext(
    { userId: user.id, role: getRole(user) ?? 'LEARNER' },
    (tx) => tx.wioaDocumentVersion.findUniqueOrThrow({ where: { id: versionId } }),
  );
  return getWioaDocumentSignedUrl(rlsVersion.storagePath);
}

/** Staff document review (spec Section 9/22 — accept, reject, or request resubmission), against
 * the master case's eligibility checklist. Coordinator for any case, Partner Staff only for their
 * assigned case. */
export async function setWioaDocumentStatus(
  documentId: string,
  status: 'ACCEPTED' | 'REJECTED',
  rejectionReason?: string,
): Promise<WioaActionResult> {
  const doc = await prisma.wioaDocument.findUniqueOrThrow({ where: { id: documentId } });
  const staff = await requireMasterCaseAccess(doc.masterCaseId);
  const resolvedRejectionReason =
    status === 'REJECTED' ? rejectionReason?.trim() || 'Resubmission required.' : null;
  // Expected validation, returned not thrown — called from WioaCaseDetailView on
  // /coordinator/[caseId], the page CLAUDE.local.md #11's incident happened on.
  if (resolvedRejectionReason && containsSsnPattern(resolvedRejectionReason)) {
    return { ok: false, error: 'Rejection reason cannot contain a Social Security Number.' };
  }

  await withRlsContext({ userId: staff.id, role: getRole(staff) ?? '' }, (tx) =>
    tx.wioaDocument.update({
      where: { id: documentId },
      data: {
        status,
        reviewedBy: staff.id,
        reviewedAt: new Date(),
        rejectionReason: resolvedRejectionReason,
      },
    }),
  );

  await logAuditEvent({
    actor: staff,
    action: 'REVIEW_WIOA_DOCUMENT',
    targetType: 'WioaDocument',
    targetId: documentId,
    metadata: { status },
  });

  revalidatePath('/coordinator');
  revalidatePath('/partner');
  return { ok: true };
}

/** Staff-driven eligibility status transition (master case) — linear, not skippable/reversible
 * except into CLOSED_INELIGIBLE. Optionally creates an ORIENTATION/INTAKE Appointment row in the
 * same action when advancing into an appointment-shaped status. */
/** Expected validation failures are returned, not thrown — Next.js's cacheComponents/PPR
 * resumable-tree reconciliation can swallow a thrown Server Action error on a page whose render
 * shape varies with case data (CLAUDE.local.md #11), replacing it with a useless generic
 * "Minified React error #441" that hides the real message from the Coordinator. Only genuinely
 * unexpected failures (access-control, not-found) still throw. */
export type WioaActionResult = { ok: true } | { ok: false; error: string };

/** The coordinator eligibility stepper's (2026-12-01) per-transition captures — `WioaCase`'s 4 new
 * fields. Optional at the type level since most transitions don't use any of them; which ones are
 * actually required for a given `nextStatus` is enforced below, mirroring
 * `getEligibilityBlockReason` (`src/lib/wioa/status.ts`)'s client-side preview of the same rules. */
export type WioaEligibilityStepFields = {
  orientationOutcome?: string;
  calJobsAccountId?: string;
  eligibilityDeterminationNotes?: string;
  closureReason?: string;
};

export async function advanceWioaEligibilityStatus(
  masterCaseId: string,
  nextStatus: WioaEligibilityStatus,
  appointment?: { type: AppointmentType; scheduledAt: string; notes?: string },
  fields?: WioaEligibilityStepFields,
): Promise<WioaActionResult> {
  const staff = await requireMasterCaseAccess(masterCaseId);

  let fromStatus: string;
  try {
    fromStatus = await withRlsContext(
      { userId: staff.id, role: getRole(staff) ?? '' },
      async (tx) => {
        const current = await tx.wioaCase.findUniqueOrThrow({
          where: { id: masterCaseId },
          include: { documents: { include: { requirement: true } } },
        });
        const allowed = nextEligibilityStatusOptions(current.status);
        if (!allowed.includes(nextStatus)) {
          // Most often someone else (or this coordinator, in another tab) already advanced the
          // case since this page loaded — found 2026-12-01 when a stale "Awaiting Response" page
          // tried to re-advance a case a concurrent session had already moved to "Orientation
          // Scheduled," surfacing as the unhelpful raw-enum "Cannot move a case from
          // ORIENTATION_SCHEDULED to ORIENTATION_SCHEDULED." Human labels + a refresh hint instead.
          throw new Error(
            `This case is already at "${WIOA_STATUS_LABEL[current.status]}" — ` +
              `someone may have updated it since this page loaded. Refresh to see its current status.`,
          );
        }

        // A case could previously reach DOCUMENTS_SUBMITTED while every required document was
        // still MISSING (found 2026-12-01 — the Documents panel showed "0 accepted"/all MISSING
        // while the status stepper let the Coordinator mark it submitted anyway). Gate the one
        // transition that claims the learner has actually uploaded something.
        if (nextStatus === 'DOCUMENTS_SUBMITTED') {
          const missing = current.documents.filter((d) => d.status === 'MISSING');
          if (missing.length > 0) {
            const names = missing.map((d) => d.requirement.name).join(', ');
            throw new Error(
              `Cannot mark Documents Submitted — the following documents still haven't been uploaded: ${names}.`,
            );
          }
        }

        // Backlog gap fix (docs/build/WIOA_BUILD_WORKFLOW.md changelog #1): a case could
        // previously reach WIOA_ELIGIBLE while required documents were still unreviewed or
        // rejected. Gate the one transition where eligibility is actually determined.
        if (nextStatus === 'WIOA_ELIGIBLE') {
          const unresolved = current.documents.filter(
            (d) => d.status !== 'ACCEPTED' && d.status !== 'NOT_APPLICABLE',
          );
          if (unresolved.length > 0) {
            const names = unresolved.map((d) => d.requirement.name).join(', ');
            throw new Error(
              `Cannot mark this case WIOA Eligible — the following documents still need to be accepted: ${names}.`,
            );
          }
        }

        // Coordinator eligibility stepper (2026-12-01) — mirrors getEligibilityBlockReason's
        // client-side preview of these same 3 gates; kept here too since `fields` is server input
        // and must not be trusted to have already been checked.
        const orientationOutcome = fields?.orientationOutcome?.trim() || undefined;
        if (nextStatus === 'ORIENTATION_COMPLETED') {
          if (!orientationOutcome) {
            throw new Error('Record the orientation outcome to continue.');
          }
          if (!ORIENTATION_ATTENDED_OUTCOMES.includes(orientationOutcome)) {
            throw new Error(
              `Orientation outcome is "${orientationOutcome}" — the learner must attend before this case can advance.`,
            );
          }
        }
        const calJobsAccountId = fields?.calJobsAccountId?.trim() || undefined;
        if (nextStatus === 'CALJOBS_COMPLETED' && !calJobsAccountId) {
          throw new Error('Record the CalJOBS account ID to continue.');
        }
        const closureReason = fields?.closureReason?.trim() || undefined;
        if (nextStatus === 'CLOSED_INELIGIBLE' && !closureReason) {
          throw new Error('A reason is required to close this case as ineligible.');
        }
        const eligibilityDeterminationNotes =
          fields?.eligibilityDeterminationNotes?.trim() || undefined;

        await tx.wioaCase.update({
          where: { id: masterCaseId },
          data: {
            status: nextStatus,
            closedAt: nextStatus === 'CLOSED_INELIGIBLE' ? new Date() : undefined,
            orientationOutcome:
              nextStatus === 'ORIENTATION_COMPLETED' ? orientationOutcome : undefined,
            calJobsAccountId: nextStatus === 'CALJOBS_COMPLETED' ? calJobsAccountId : undefined,
            eligibilityDeterminationNotes:
              nextStatus === 'WIOA_ELIGIBLE' ? eligibilityDeterminationNotes : undefined,
            closureReason: nextStatus === 'CLOSED_INELIGIBLE' ? closureReason : undefined,
          },
        });

        await tx.wioaStatusHistory.create({
          data: { masterCaseId, status: nextStatus, changedBy: staff.id },
        });

        if (appointment) {
          const notes = appointment.notes?.trim() || undefined;
          if (notes && containsSsnPattern(notes)) {
            throw new Error('Appointment notes cannot contain a Social Security Number.');
          }
          await tx.appointment.create({
            data: {
              masterCaseId,
              type: appointment.type,
              scheduledAt: new Date(appointment.scheduledAt),
              notes,
            },
          });
        }

        return current.status;
      },
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not advance this case.',
    };
  }

  await logAuditEvent({
    actor: staff,
    action: 'ADVANCE_WIOA_CASE_STATUS',
    targetType: 'WioaCase',
    targetId: masterCaseId,
    metadata: { from: fromStatus, to: nextStatus },
  });

  // Status change on the master case read by getFundingStatusForLearners() (cacheTag
  // 'wioa-funding-status'); an appointment, when provided, is read by
  // getUpcomingWioaAppointments() (cacheTag 'wioa-upcoming-appointments').
  updateTag('wioa-funding-status');
  if (appointment) updateTag('wioa-upcoming-appointments');

  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/partner');
  revalidatePath(`/partner/${masterCaseId}`);
  revalidatePath('/learner/funding');
  return { ok: true };
}

/** 2026-12-04 gap fix — picking "Rescheduled" in the orientation-outcome dropdown (`CurrentStatusCard`)
 * previously saved nothing at all: the outcome isn't in `ORIENTATION_ATTENDED_OUTCOMES`, so
 * `advanceWioaEligibilityStatus` always refuses it, and there was no other way to capture a new
 * time. The learner's Appointments view kept showing the original (now-missed) time forever. This
 * is a separate action, not a status transition — the case stays at ORIENTATION_SCHEDULED, only
 * the appointment and the outcome label change. The existing open ORIENTATION appointment is
 * marked `supersededAt` rather than edited or deleted, and a new row carries the new time, so the
 * original stays visible as history (same append-only pattern as WioaStatusHistory). */
export async function rescheduleOrientationAppointment(
  masterCaseId: string,
  newScheduledAt: string,
  notes?: string,
): Promise<WioaActionResult> {
  const staff = await requireMasterCaseAccess(masterCaseId);
  const trimmedNotes = notes?.trim() || undefined;
  if (trimmedNotes && containsSsnPattern(trimmedNotes)) {
    return { ok: false, error: 'Appointment notes cannot contain a Social Security Number.' };
  }
  if (!newScheduledAt || Number.isNaN(new Date(newScheduledAt).getTime())) {
    return { ok: false, error: 'A valid new date/time is required to reschedule.' };
  }

  let learnerId: string;
  try {
    learnerId = await withRlsContext(
      { userId: staff.id, role: getRole(staff) ?? '' },
      async (tx) => {
        const current = await tx.wioaCase.findUniqueOrThrow({
          where: { id: masterCaseId },
          select: { status: true, learnerId: true },
        });
        if (current.status !== 'ORIENTATION_SCHEDULED') {
          throw new Error(
            `This case is at "${WIOA_STATUS_LABEL[current.status]}" — orientation can only be ` +
              `rescheduled while awaiting it. Refresh to see its current status.`,
          );
        }

        const open = await tx.appointment.findFirst({
          where: { masterCaseId, type: 'ORIENTATION', completedAt: null, supersededAt: null },
          orderBy: { scheduledAt: 'desc' },
        });
        if (open) {
          await tx.appointment.update({
            where: { id: open.id },
            data: { supersededAt: new Date() },
          });
        }

        await tx.appointment.create({
          data: {
            masterCaseId,
            type: 'ORIENTATION',
            scheduledAt: new Date(newScheduledAt),
            notes: trimmedNotes,
          },
        });

        await tx.wioaCase.update({
          where: { id: masterCaseId },
          data: { orientationOutcome: 'Rescheduled' },
        });

        return current.learnerId;
      },
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reschedule this appointment.',
    };
  }

  await logAuditEvent({
    actor: staff,
    action: 'RESCHEDULE_WIOA_ORIENTATION',
    targetType: 'WioaCase',
    targetId: masterCaseId,
    metadata: { newScheduledAt },
  });

  updateTag('wioa-upcoming-appointments');
  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/partner');
  revalidatePath(`/partner/${masterCaseId}`);
  revalidatePath('/learner/funding');

  await emitNotification({
    userId: learnerId,
    type: 'APPOINTMENT_RESCHEDULED',
    title: 'Orientation rescheduled',
    body: `Your orientation has been rescheduled to ${new Date(newScheduledAt).toLocaleString()}.`,
    link: `/learner/funding/appointments/${masterCaseId}`,
  });

  return { ok: true };
}

/** Q9c (docs/plans/wioa-spec-alignment-kickoff.md #9) — marks the scripted "I am interested in
 * ETPL training" moment, which only ever happens verbally between the learner and their case
 * manager. A one-way, idempotent milestone timestamp, not a pipeline status — staff set it once
 * when they learn it happened; there's no "unmark." */
export async function markWioaEtplInterestDeclared(
  masterCaseId: string,
): Promise<WioaActionResult> {
  const staff = await requireMasterCaseAccess(masterCaseId);

  await withRlsContext({ userId: staff.id, role: getRole(staff) ?? '' }, (tx) =>
    tx.wioaCase.update({
      where: { id: masterCaseId },
      data: { etplInterestDeclaredAt: new Date() },
    }),
  );

  await logAuditEvent({
    actor: staff,
    action: 'MARK_WIOA_ETPL_INTEREST_DECLARED',
    targetType: 'WioaCase',
    targetId: masterCaseId,
  });

  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/partner');
  revalidatePath(`/partner/${masterCaseId}`);
  return { ok: true };
}

/** Q9e (docs/plans/wioa-spec-alignment-kickoff.md #9) — lets staff add a one-off document
 * requirement to an already-open case (a case manager's ad-hoc ask, e.g. "also send me X"), not
 * covered by the board's standard checklist. Creates a board-scoped `WioaDocumentRequirement`
 * flagged `adHoc: true` (so it never leaks onto a future case on the same board — see the
 * `adHoc: false` filters in `createCaseDocumentChecklist`/`getApplicableDocumentRequirements`/
 * `getAllWioaDocumentRequirements`) plus the one `WioaDocument` row for this case. Participates in
 * the existing `WIOA_ELIGIBLE` gate above like any other document — an unresolved ad-hoc ask
 * blocks eligibility the same way a missed standard one does, matching the real-world intent that
 * a case manager's extra ask still has to be satisfied. */
export async function addAdHocWioaDocumentRequirement(
  masterCaseId: string,
  name: string,
  description: string,
): Promise<WioaActionResult> {
  const staff = await requireMasterCaseAccess(masterCaseId);
  const trimmedName = name.trim();
  if (!trimmedName) {
    return { ok: false, error: 'Enter a name for this document requirement.' };
  }

  const masterCase = await prisma.wioaCase.findUniqueOrThrow({ where: { id: masterCaseId } });
  if (!masterCase.workforceBoardId) {
    return { ok: false, error: "This case isn't matched to a workforce board yet." };
  }

  await withRlsContext({ userId: staff.id, role: getRole(staff) ?? '' }, async (tx) => {
    const requirement = await tx.wioaDocumentRequirement.create({
      data: {
        workforceBoardId: masterCase.workforceBoardId!,
        name: trimmedName,
        description: description.trim(),
        conditional: false,
        applicableRule: null,
        adHoc: true,
      },
    });
    await tx.wioaDocument.create({
      data: { masterCaseId, requirementId: requirement.id, status: 'MISSING' },
    });
  });

  await logAuditEvent({
    actor: staff,
    action: 'ADD_ADHOC_WIOA_DOCUMENT_REQUIREMENT',
    targetType: 'WioaCase',
    targetId: masterCaseId,
    metadata: { name: trimmedName },
  });

  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/partner');
  revalidatePath(`/partner/${masterCaseId}`);
  return { ok: true };
}

/** Staff-driven funding status transition (per course-case) — fires CourseUnlock when funding
 * reaches TUITION_APPROVED (WIOA_INTEGRATION_PLAN.md Section 4, the WIOA module's only write into
 * Enrollment's world). Optionally creates a FOLLOWUP Appointment tagged to this course-case. */
export async function advanceWioaFundingStatus(
  courseCaseId: string,
  nextStatus: WioaFundingStatus,
  appointment?: { scheduledAt: string; notes?: string },
): Promise<WioaActionResult> {
  const staff = await requireCourseCaseAccess(courseCaseId);

  let fromStatus: string;
  let masterCaseId: string;
  try {
    const result = await withRlsContext(
      { userId: staff.id, role: getRole(staff) ?? '' },
      async (tx) => {
        const current = await tx.wioaCourseCase.findUniqueOrThrow({
          where: { id: courseCaseId },
          include: { fundingRequest: { include: { authorization: true } } },
        });
        const allowed = nextFundingStatusOptions(current.status);
        if (!allowed.includes(nextStatus)) {
          throw new Error(
            `Cannot move this funding request from ${current.status} to ${nextStatus}.`,
          );
        }

        // Mirrors getFundingStatusBlockReason's client-side preview in FundingPipelineCard
        // (src/components/wioa/WioaCaseDetailView.tsx) — found missing 2026-11-29: this status
        // could previously reach e.g. TUITION_APPROVED with its own ITA/approved-amount/approval-
        // date fields still empty. Keep both call sites pointed at the same helper.
        const statusBlockReason = getFundingStatusBlockReason(
          {
            trainingProgram: current.fundingRequest?.trainingProgram ?? null,
            etplProviderConfirmed: current.fundingRequest?.etplProviderConfirmed ?? null,
            requestedAmount: current.fundingRequest?.requestedAmount ?? null,
            submittedAt: current.fundingRequest?.submittedAt ?? null,
            caseManagerNotifiedAt: current.fundingRequest?.caseManagerNotifiedAt ?? null,
            fundingReviewStatus: current.fundingRequest?.fundingReviewStatus ?? null,
            itaIssuedAt: current.fundingRequest?.authorization?.itaIssuedAt ?? null,
            approvedAmount: current.fundingRequest?.authorization?.approvedAmount ?? null,
            approvalDate: current.fundingRequest?.authorization?.approvalDate ?? null,
            trainingStartDate: current.fundingRequest?.authorization?.trainingStartDate ?? null,
          },
          nextStatus,
        );
        if (statusBlockReason) {
          throw new Error(statusBlockReason);
        }

        const terminal =
          nextStatus === 'FUNDING_DECLINED' || nextStatus === 'APPRENTICESHIP_ENROLLMENT_COMPLETE';

        await tx.wioaCourseCase.update({
          where: { id: courseCaseId },
          data: { status: nextStatus, closedAt: terminal ? new Date() : undefined },
        });

        await tx.wioaFundingStatusHistory.create({
          data: { courseCaseId, status: nextStatus, changedBy: staff.id },
        });

        if (nextStatus === 'TUITION_APPROVED') {
          const existingUnlock = await tx.courseUnlock.findUnique({
            where: {
              learnerId_courseId: { learnerId: current.learnerId, courseId: current.courseId },
            },
          });
          if (!existingUnlock) {
            await tx.courseUnlock.create({
              data: {
                learnerId: current.learnerId,
                courseId: current.courseId,
                source: 'WIOA_FUNDING',
                grantedBy: staff.id,
              },
            });
          }
        }

        if (appointment) {
          const notes = appointment.notes?.trim() || undefined;
          if (notes && containsSsnPattern(notes)) {
            throw new Error('Appointment notes cannot contain a Social Security Number.');
          }
          await tx.appointment.create({
            data: {
              masterCaseId: current.masterCaseId,
              courseCaseId,
              type: 'FOLLOWUP',
              scheduledAt: new Date(appointment.scheduledAt),
              notes,
            },
          });
        }

        return { fromStatus: current.status, masterCaseId: current.masterCaseId };
      },
    );
    fromStatus = result.fromStatus;
    masterCaseId = result.masterCaseId;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not advance this funding request.',
    };
  }

  await logAuditEvent({
    actor: staff,
    action: 'ADVANCE_WIOA_FUNDING_STATUS',
    targetType: 'WioaCourseCase',
    targetId: courseCaseId,
    metadata: { from: fromStatus, to: nextStatus },
  });

  // Status change read by getFundingStatusForLearners() (cacheTag 'wioa-funding-status') and,
  // since this is the only mutator that can move a course-case into/out of FUNDED_COURSE_STATUSES,
  // getFundedCaseCount() (cacheTag 'wioa-funded-case-count'). An appointment, when provided, is
  // read by getUpcomingWioaAppointments() (cacheTag 'wioa-upcoming-appointments').
  updateTag('wioa-funding-status');
  updateTag('wioa-funded-case-count');
  if (appointment) updateTag('wioa-upcoming-appointments');

  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/partner');
  revalidatePath('/learner/funding');
  return { ok: true };
}

function optionalDate(value?: string): Date | null {
  return value ? new Date(value) : null;
}

export type WioaFundingFields = {
  trainingProgram?: string;
  etplProviderConfirmed: boolean;
  submittedAt?: string;
  caseManagerNotifiedAt?: string;
  /** What NFCAP asked the workforce board for — the "requested" side of Funding Impact
   * Reporting's requested-vs-approved comparison. Independent of FundingAuthorization's
   * approvedAmount, which only ever captures what was granted. */
  requestedAmount?: number;
  fundingReviewStatus?: string;
  requestStatus?: string;
  itaIssuedAt?: string;
  approvedAmount?: number;
  approvalDate?: string;
  trainingStartDate?: string;
  authorizationStatus?: string;
};

/** Funding Approval Sequencing Fix (docs/client/NFCAP_LMS_Feature_Detail_Client.md: "Prevent
 * funding paperwork from being completed earlier in the process than it logically should be").
 * The funding form always resubmits every field's current value, so `fields` alone is the
 * complete picture of what this save would record, and is enough to validate against. The rule
 * itself lives in `getFundingSequencingBlockReason` (src/lib/wioa/status.ts) so this server check
 * and `FundingDetailsSection`'s client-side proactive gating
 * (docs/plans/coordinator-status-gating-kickoff.md, Finding 3) can't drift apart.
 * SAFE-THROW: this helper's only caller, updateWioaFunding, wraps the call in a try/catch that
 * converts this throw to { ok: false, error }. */
function validateFundingSequencing(fields: WioaFundingFields): void {
  const reason = getFundingSequencingBlockReason(fields);
  if (reason) throw new Error(reason);
}

/** Coordinator-only (Partner Staff's dashboard excludes funding data entirely, not just its
 * display; this is the write side of that boundary). Upserts the course-case's
 * EtplFundingRequest and its FundingAuthorization together. */
export async function updateWioaFunding(
  courseCaseId: string,
  fields: WioaFundingFields,
): Promise<WioaActionResult> {
  const coordinator = await requireCoordinator();

  let masterCaseId: string;
  try {
    validateFundingSequencing(fields);

    masterCaseId = await withRlsContext(
      { userId: coordinator.id, role: 'WIOA_COORDINATOR' },
      async (tx) => {
        const courseCase = await tx.wioaCourseCase.findUniqueOrThrow({
          where: { id: courseCaseId },
          select: { masterCaseId: true },
        });
        const fundingRequest = await tx.etplFundingRequest.upsert({
          where: { wioaCaseId: courseCaseId },
          update: {
            trainingProgram: fields.trainingProgram?.trim() || null,
            etplProviderConfirmed: fields.etplProviderConfirmed,
            submittedAt: optionalDate(fields.submittedAt),
            caseManagerNotifiedAt: optionalDate(fields.caseManagerNotifiedAt),
            requestedAmount: fields.requestedAmount ?? null,
            fundingReviewStatus: fields.fundingReviewStatus?.trim() || null,
            status: fields.requestStatus?.trim() || null,
          },
          create: {
            wioaCaseId: courseCaseId,
            trainingProgram: fields.trainingProgram?.trim() || null,
            etplProviderConfirmed: fields.etplProviderConfirmed,
            submittedAt: optionalDate(fields.submittedAt),
            caseManagerNotifiedAt: optionalDate(fields.caseManagerNotifiedAt),
            requestedAmount: fields.requestedAmount ?? null,
            fundingReviewStatus: fields.fundingReviewStatus?.trim() || null,
            status: fields.requestStatus?.trim() || null,
          },
        });

        await tx.fundingAuthorization.upsert({
          where: { fundingRequestId: fundingRequest.id },
          update: {
            itaIssuedAt: optionalDate(fields.itaIssuedAt),
            approvedAmount: fields.approvedAmount ?? null,
            approvalDate: optionalDate(fields.approvalDate),
            trainingStartDate: optionalDate(fields.trainingStartDate),
            status: fields.authorizationStatus?.trim() || null,
          },
          create: {
            fundingRequestId: fundingRequest.id,
            itaIssuedAt: optionalDate(fields.itaIssuedAt),
            approvedAmount: fields.approvedAmount ?? null,
            approvalDate: optionalDate(fields.approvalDate),
            trainingStartDate: optionalDate(fields.trainingStartDate),
            status: fields.authorizationStatus?.trim() || null,
          },
        });

        return courseCase.masterCaseId;
      },
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not save funding details.',
    };
  }

  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/learner/funding');
  return { ok: true };
}

/** Admin/Coordinator assigns the learner's master case to a Partner Staff account
 * (WIOA_INTEGRATION_PLAN.md Section 5 — this is what makes PARTNER_STAFF's "assigned students
 * only" scoping real). Pass `null` to unassign. Assignment is purely learner-level
 * (docs/plans/wioa-spec-alignment-kickoff.md #1) — a single write on the master case, no fan-out
 * needed now that funding course-cases don't carry their own copy of it. */
export async function assignWioaCasePartnerStaff(
  masterCaseId: string,
  partnerStaffId: string | null,
): Promise<WioaActionResult> {
  const user = await requireUser();
  const role = getRole(user);
  // SAFE-THROW: genuine access control, not a data-dependent validation — this runs before any of
  // WioaCaseDetailView/WioaCaseListView's conditional rendering is reached, so it stays a throw
  // and hits the error boundary like the rest of this file's access-control checks.
  if (role !== 'ADMIN' && role !== 'WIOA_COORDINATOR') {
    throw new Error('Admin or Coordinator access required.');
  }

  // Previously accepted any id with no check it was even a Partner Staff account, active or not —
  // getPartnerStaffRoster (src/lib/data/learners.ts) already excludes deactivated staff, so this
  // reuses the exact same roster the UI's own dropdown is built from rather than re-deriving it.
  // Returned, not thrown (CLAUDE.md's "Error handling convention") — this is an expected failure
  // (a stale dropdown option, not a broken app) on /coordinator/[caseId] and /partner, both pages
  // whose render shape varies with case data (CLAUDE.local.md #11).
  if (partnerStaffId !== null) {
    const roster = await getPartnerStaffRoster();
    if (!roster.some((p) => p.id === partnerStaffId)) {
      return { ok: false, error: 'That account is not an active Partner Staff member.' };
    }
  }

  await withRlsContext({ userId: user.id, role }, (tx) =>
    tx.wioaCase.update({
      where: { id: masterCaseId },
      data: { assignedPartnerStaffId: partnerStaffId },
    }),
  );

  await logAuditEvent({
    actor: user,
    action: 'ASSIGN_WIOA_CASE_PARTNER_STAFF',
    targetType: 'WioaCase',
    targetId: masterCaseId,
    metadata: { partnerStaffId },
  });

  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  revalidatePath('/partner');
  return { ok: true };
}

/** Clears a Partner Staff account's open case assignments — called when they lose the
 * PARTNER_STAFF role (`updateUserRole`, src/lib/actions/roles.ts) or get deactivated
 * (`setUserActive`, src/lib/actions/users.ts). Neither of those actions used to touch WioaCase at
 * all, so a case stayed "Assigned to [someone who can no longer act on it]" indefinitely with
 * nothing surfacing that to the Coordinator. Returns the count so the caller can fold it into its
 * own audit-log entry rather than this writing a second, separate one. `actingAdminId` is the
 * admin making the role/status change, not the Partner Staff account being unassigned — same
 * convention as `assignWioaCasePartnerStaff` passing the real caller into `withRlsContext`. */
export async function unassignPartnerStaffCases(
  actingAdminId: string,
  partnerStaffId: string,
): Promise<number> {
  const { count } = await withRlsContext({ userId: actingAdminId, role: 'ADMIN' }, (tx) =>
    tx.wioaCase.updateMany({
      where: { assignedPartnerStaffId: partnerStaffId },
      data: { assignedPartnerStaffId: null },
    }),
  );
  if (count > 0) {
    revalidatePath('/coordinator');
    revalidatePath('/partner');
  }
  return count;
}

/** Partner Staff/Coordinator follow-up note on a learner's case (PTN02-LearnerDetail's "Add a
 * note") — logged as a WioaCommunication with the NOTE channel against the master case, which
 * `getWioaCommunications` explicitly excludes from the learner's own Funding-page outreach log.
 * `recipient` is a fixed placeholder, not a real address — nothing is sent. */
export async function addWioaCaseNote(
  masterCaseId: string,
  body: string,
): Promise<WioaActionResult> {
  const user = await requireMasterCaseAccess(masterCaseId);
  const role = getRole(user) ?? 'PARTNER_STAFF';
  const trimmed = body.trim();
  // Expected validation, returned not thrown — called from WioaCaseListView/PartnerRosterView/
  // PartnerTraineeDetailView, all pages whose render shape varies with case data.
  if (!trimmed) return { ok: false, error: 'Note cannot be empty.' };
  if (trimmed.length > 2000) return { ok: false, error: 'Note is too long.' };

  await withRlsContext({ userId: user.id, role }, async (tx) => {
    const masterCase = await tx.wioaCase.findUniqueOrThrow({
      where: { id: masterCaseId },
      select: { learnerId: true },
    });
    await tx.wioaCommunication.create({
      data: {
        learnerId: masterCase.learnerId,
        masterCaseId,
        channel: 'NOTE',
        recipient: 'internal note',
        body: trimmed,
      },
    });
  });

  revalidatePath('/partner');
  revalidatePath(`/partner/${masterCaseId}`);
  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);
  return { ok: true };
}

/** Sends a real reminder email (src/lib/email.ts — Resend) listing the master case's
 * missing/rejected eligibility documents, and logs it the same way sendWioaOutreach does. Known
 * limitation carried over from Phase 2 (docs/build/PHASE_2_PROGRESS.md): no sending domain is
 * verified in Resend yet, so delivery only actually reaches Resend's own verified test address
 * until that's resolved — sendEmail() still runs for real and the WioaCommunication log entry is
 * real either way. */
export async function sendWioaCaseReminder(masterCaseId: string): Promise<WioaActionResult> {
  const user = await requireMasterCaseAccess(masterCaseId);
  const role = getRole(user) ?? 'PARTNER_STAFF';
  try {
    await enforceRateLimit(user.id, 'wioa-case-reminder', 20, 15 * 60 * 1000);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Too many attempts.' };
  }

  const { learnerId, missingDocumentNames } = await withRlsContext(
    { userId: user.id, role },
    async (tx) => {
      const masterCase = await tx.wioaCase.findUniqueOrThrow({
        where: { id: masterCaseId },
        include: { documents: { include: { requirement: true } } },
      });
      return {
        learnerId: masterCase.learnerId,
        missingDocumentNames: masterCase.documents
          .filter((d) => d.status === 'MISSING' || d.status === 'REJECTED')
          .map((d) => d.requirement.name),
      };
    },
  );

  // Supabase Auth Admin API call — must happen outside the RLS transaction above (CLAUDE.md
  // performance conventions: never hold a pooler slot across a network call).
  const learner = await getLearnerById(learnerId);
  // Expected failure, returned not thrown — called from WioaCaseListView/PartnerRosterView/
  // PartnerTraineeDetailView, same reasoning as addWioaCaseNote above.
  if (!learner?.email) return { ok: false, error: 'Learner has no email on file.' };

  const subject = `Reminder: documents needed for your WIOA case`;
  const list =
    missingDocumentNames.length > 0
      ? `<ul>${missingDocumentNames.map((name) => `<li>${name}</li>`).join('')}</ul>`
      : '<p>Please check your document checklist for anything still outstanding.</p>';
  const html = `<p>Hi ${learner.name || 'there'},</p><p>This is a reminder that the following document(s) are still needed for your WIOA eligibility case:</p>${list}<p>Thanks,<br/>NFCAP</p>`;

  // Spec Section 19 (docs/plans/wioa-spec-alignment-kickoff.md #7) — same fix as sendWioaOutreach:
  // a failed send gets its own logged row instead of vanishing.
  let failureReason: string | null = null;
  let messageId: string | null = null;
  try {
    const result = await sendEmail({ to: learner.email, subject, html });
    messageId = result.id;
  } catch (err) {
    failureReason = err instanceof Error ? err.message : 'Unknown error';
  }

  await withRlsContext({ userId: user.id, role }, (tx) =>
    tx.wioaCommunication.create({
      data: {
        learnerId,
        masterCaseId,
        channel: 'EMAIL',
        recipient: learner.email,
        subject,
        body: html,
        status: failureReason ? 'FAILED' : 'SENT',
        failureReason,
        externalMessageId: messageId,
      },
    }),
  );

  revalidatePath('/partner');
  revalidatePath(`/partner/${masterCaseId}`);
  revalidatePath('/coordinator');
  revalidatePath(`/coordinator/${masterCaseId}`);

  if (failureReason) {
    return { ok: false, error: 'Could not send this reminder email. Please try again.' };
  }
  return { ok: true };
}

/** Refetch hook for the Coordinator and Partner Staff case-detail real-time views
 * (docs/plans/realtime-sync-architecture-kickoff.md) — called by TanStack Query on cache
 * invalidation, not by any UI action. Reuses the exact same authorization gate
 * (`requireMasterCaseAccess`) and authorized data path (`getWioaCaseDetail` under
 * `withRlsContext`) as each page's own server-side initial fetch, so a client-triggered refetch
 * can never see more than a direct page load would. `includeFunding` is gated on role, not
 * hardcoded true, to match each page's own existing fetch exactly — Partner Staff's page
 * (`src/app/partner/[caseId]/page.tsx`) never requests funding data, and this refetch path must
 * not leak it into that role's client bundle just because this function is shared
 * (`CLAUDE.local.md` #6's lesson). */
export async function fetchWioaCaseDetailForCoordinator(
  masterCaseId: string,
): Promise<WioaCaseDetail | null> {
  const staff = await requireMasterCaseAccess(masterCaseId);
  const role = getRole(staff);
  return getWioaCaseDetail({ userId: staff.id, role: role ?? '' }, masterCaseId, {
    includeFunding: role === 'WIOA_COORDINATOR',
  });
}

/** Phase 3 rollout, Learner Funding slice (`docs/plans/realtime-sync-architecture-kickoff.md`) —
 * the client-triggered refetch behind `/learner/funding`'s real-time wrapper, invoked only on a
 * matching Broadcast event, never by a UI action. Always resolves "the signed-in learner's own
 * data" from the session itself — there is no caller-supplied learner id to trust or reject,
 * unlike the staff-facing fetch above. Same authorized data path
 * (`withRlsContext`-backed `getWioaCasesForLearner`/`getWioaCourseFundingForLearner`) as the
 * page's own server-side initial fetch in `src/app/learner/funding/page.tsx`. */
export async function fetchWioaFundingDataForLearner(): Promise<{
  cases: WioaCaseRecord[];
  fundingRequests: WioaCourseFundingRecord[];
  communications: WioaCommunicationRecord[];
}> {
  const user = await requireUser();
  const viewer = { userId: user.id, role: getRole(user) ?? 'LEARNER' };
  const [cases, fundingRequests, communications] = await Promise.all([
    getWioaCasesForLearner(viewer, user.id),
    getWioaCourseFundingForLearner(viewer, user.id),
    // Batch 2 (2026-12-04): WioaCommunication now has a trigger
    // (20261204120000_add_appointment_communication_realtime_broadcast) — folded into this
    // view's query instead of staying a static prop, same as cases/fundingRequests.
    getWioaCommunications(viewer, user.id),
  ]);
  return { cases, fundingRequests, communications };
}

/** Batch extension of the Realtime rollout to the list/roster pages the original Event Ownership
 * Matrix never covered (`docs/plans/realtime-sync-architecture-kickoff.md`) — reuses the same
 * `WioaCase`/`WioaCourseCase`/`WioaDocument` triggers and `user:<userId>` topic as every detail
 * view above; no new migration. Mirrors `/coordinator`'s own server-side fetch exactly. */
export async function fetchWioaCasesForCoordinatorList(): Promise<WioaCaseSummary[]> {
  const coordinator = await requireCoordinator();
  return getWioaCases({ userId: coordinator.id, role: 'WIOA_COORDINATOR' });
}

/** Same batch extension, `/coordinator/stalled`. */
export async function fetchStalledCasesForCoordinator(): Promise<{
  stalled: StalledCase[];
  totalCaseCount: number;
}> {
  const coordinator = await requireCoordinator();
  const viewer = { userId: coordinator.id, role: 'WIOA_COORDINATOR' as const };
  const [stalled, allCases] = await Promise.all([getStalledCases(viewer), getWioaCases(viewer)]);
  return { stalled, totalCaseCount: allCases.length };
}

/** Same batch extension, `/partner` — mirrors that page's own row-building (cases + per-learner
 * progress + cohort membership) exactly, since `PartnerRosterRow` isn't a plain data-layer type. */
export async function fetchWioaRosterForPartner(): Promise<{
  rows: PartnerRosterRow[];
  followUpQueue: Awaited<ReturnType<typeof getWioaReportingSummary>>['followUpQueue'];
  phaseCounts: Awaited<ReturnType<typeof getWioaReportingSummary>>['phaseCounts'];
  documentReadiness: Awaited<ReturnType<typeof getWioaReportingSummary>>['documentReadiness'];
}> {
  const user = await requirePartnerStaff();
  const viewer = { userId: user.id, role: 'PARTNER_STAFF' as const };

  const [cases, pathwayCourses, summary] = await Promise.all([
    getWioaCases(viewer, { assignedPartnerStaffId: user.id }),
    getCoursePathwayList(),
    getWioaReportingSummary(viewer, { assignedPartnerStaffId: user.id, includeFunding: false }),
  ]);

  const [progressByLearner, cohortMembershipByLearner] = await Promise.all([
    getProgressByLearner(cases.map((c) => c.learnerId)),
    getCohortMembershipsForLearners(cases.map((c) => c.learnerId)),
  ]);

  const rows: PartnerRosterRow[] = cases.map((c) => {
    const progress = progressByLearner[c.learnerId] ?? {};
    const enrolledCount = pathwayCourses.filter((course) => progress[course.id]?.enrolled).length;
    return {
      ...c,
      enrolledCount,
      totalCourseCount: pathwayCourses.length,
      cohortName: cohortMembershipByLearner.get(c.learnerId)?.cohortName ?? null,
    };
  });

  return {
    rows,
    followUpQueue: summary.followUpQueue,
    phaseCounts: summary.phaseCounts,
    documentReadiness: summary.documentReadiness,
  };
}

/** Realtime rollout, Batch 5 (`docs/plans/realtime-sync-architecture-kickoff.md`) —
 * `/coordinator/reports`'s own data, unchanged from that page's server-side render. */
export async function fetchWioaReportingSummaryForCoordinator(): Promise<WioaReportingSummary> {
  const coordinator = await requireCoordinator();
  return getWioaReportingSummary(
    { userId: coordinator.id, role: 'WIOA_COORDINATOR' },
    { includeFunding: true },
  );
}

/** Same batch extension, `/partner/reports`. */
export async function fetchWioaReportingSummaryForPartner(): Promise<WioaReportingSummary> {
  const user = await requirePartnerStaff();
  return getWioaReportingSummary(
    { userId: user.id, role: 'PARTNER_STAFF' },
    { assignedPartnerStaffId: user.id },
  );
}
