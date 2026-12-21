import type { WioaEligibilityStatus, WioaFundingStatus } from '@/generated/prisma/enums';
import type { WioaDocumentRecord } from '@/lib/data/wioa';

/** The eligibility pipeline's UI phases (spec Section 7, steps 1-13) — one-time per student, on
 * the master case. Funding/enrollment are their own, separate phase set below (per course).
 *
 * 'Eligibility Process' was one phase covering all 8 of ORIENTATION_SCHEDULED..
 * ELIGIBILITY_UNDER_REVIEW until 2026-11-30, when its own step row (one `.elig-step` per status)
 * rendered 8-wide and overflowed its card on a real (non-mockup-width) window — found via a
 * screenshot, not caught by any automated check since this is a pure layout issue. Split into two
 * 4-step phases instead of just tightening the CSS, so every phase's step row stays the same
 * shape as Registration/Matching/Contact's already do (`WioaCaseDetailView.tsx`'s
 * `EligibilityPhasePanel`, `.elig-step`'s `max-width:170px` cap). */
export const WIOA_UI_PHASES = [
  'Registration',
  'Matching',
  'Contact',
  'Eligibility Process',
  'Eligibility Review',
] as const;

export type WioaUiPhase = (typeof WIOA_UI_PHASES)[number] | 'Closed';

export const WIOA_ELIGIBILITY_STATUS_ORDER: WioaEligibilityStatus[] = [
  'REGISTERED',
  'WORKFORCE_BOARD_MATCHED',
  'INITIAL_CONTACT_SENT',
  'AWAITING_RESPONSE',
  'ORIENTATION_SCHEDULED',
  'ORIENTATION_COMPLETED',
  'CALJOBS_COMPLETED',
  'WIOA_APPLICATION_SUBMITTED',
  'DOCUMENTS_PENDING',
  'DOCUMENTS_SUBMITTED',
  'INTAKE_APPOINTMENT_SCHEDULED',
  'ELIGIBILITY_UNDER_REVIEW',
  'WIOA_ELIGIBLE',
  'CLOSED_INELIGIBLE',
];

export const WIOA_ELIGIBILITY_STATUS_LABEL: Record<WioaEligibilityStatus, string> = {
  REGISTERED: 'Registered',
  WORKFORCE_BOARD_MATCHED: 'Workforce Board Matched',
  INITIAL_CONTACT_SENT: 'Initial Contact Sent',
  AWAITING_RESPONSE: 'Awaiting Response',
  ORIENTATION_SCHEDULED: 'Orientation Scheduled',
  ORIENTATION_COMPLETED: 'Orientation Completed',
  CALJOBS_COMPLETED: 'CalJOBS Completed',
  WIOA_APPLICATION_SUBMITTED: 'WIOA Application Submitted',
  DOCUMENTS_PENDING: 'Documents Pending',
  DOCUMENTS_SUBMITTED: 'Documents Submitted',
  INTAKE_APPOINTMENT_SCHEDULED: 'Intake Appointment Scheduled',
  ELIGIBILITY_UNDER_REVIEW: 'Eligibility Under Review',
  WIOA_ELIGIBLE: 'WIOA Eligible',
  CLOSED_INELIGIBLE: 'Closed / Ineligible',
};

/** Plain-language status text for Partner Staff — `docs/MOCKUP-INDEX.md:635-638` reads the
 * "no WIOA jargon" rule strictly for this role, so this drops the raw enum-style wording
 * `WIOA_ELIGIBILITY_STATUS_LABEL` uses (and the CalJOBS/ETPL acronyms) rather than reusing it.
 * First-pass copy, same adjustable caveat as `PARTNER_PHASE_LABEL`
 * (`PartnerRosterView.tsx`). */
export const PARTNER_ELIGIBILITY_STATUS_LABEL: Record<WioaEligibilityStatus, string> = {
  REGISTERED: 'Just signed up',
  WORKFORCE_BOARD_MATCHED: 'Matched to a workforce office',
  INITIAL_CONTACT_SENT: 'Outreach sent, waiting to hear back',
  AWAITING_RESPONSE: 'Waiting to hear back from the trainee',
  ORIENTATION_SCHEDULED: 'Orientation scheduled',
  ORIENTATION_COMPLETED: 'Orientation complete',
  CALJOBS_COMPLETED: 'State system account set up',
  WIOA_APPLICATION_SUBMITTED: 'WIOA application submitted',
  DOCUMENTS_PENDING: 'Documents needed',
  DOCUMENTS_SUBMITTED: 'Documents submitted, under review',
  INTAKE_APPOINTMENT_SCHEDULED: 'Intake appointment scheduled',
  ELIGIBILITY_UNDER_REVIEW: 'Eligibility under review',
  WIOA_ELIGIBLE: 'Eligible for WIOA funding',
  CLOSED_INELIGIBLE: 'Case closed',
};

export const WIOA_ELIGIBILITY_STATUS_PHASE: Record<WioaEligibilityStatus, WioaUiPhase> = {
  REGISTERED: 'Registration',
  WORKFORCE_BOARD_MATCHED: 'Matching',
  INITIAL_CONTACT_SENT: 'Contact',
  AWAITING_RESPONSE: 'Contact',
  ORIENTATION_SCHEDULED: 'Eligibility Process',
  ORIENTATION_COMPLETED: 'Eligibility Process',
  CALJOBS_COMPLETED: 'Eligibility Process',
  WIOA_APPLICATION_SUBMITTED: 'Eligibility Process',
  DOCUMENTS_PENDING: 'Eligibility Review',
  DOCUMENTS_SUBMITTED: 'Eligibility Review',
  INTAKE_APPOINTMENT_SCHEDULED: 'Eligibility Review',
  ELIGIBILITY_UNDER_REVIEW: 'Eligibility Review',
  WIOA_ELIGIBLE: 'Eligibility Review',
  CLOSED_INELIGIBLE: 'Closed',
};

/** Next-step guidance text for the learner activity feed (master-case, eligibility-stage). */
export const WIOA_ELIGIBILITY_STATUS_NEXT_STEP: Record<WioaEligibilityStatus, string> = {
  REGISTERED: 'Your profile is set up — next, we match you to a workforce board.',
  WORKFORCE_BOARD_MATCHED:
    "You're matched — send outreach to your workforce office to open your case.",
  INITIAL_CONTACT_SENT:
    "We've sent your outreach email. Waiting to hear back from your workforce office.",
  AWAITING_RESPONSE:
    'Waiting to hear back from your workforce office. Upload your documents while you wait.',
  ORIENTATION_SCHEDULED: 'Your orientation is scheduled — check the appointment details below.',
  ORIENTATION_COMPLETED:
    'Orientation complete. Next, create a CalJOBS account if you haven’t already.',
  CALJOBS_COMPLETED: 'CalJOBS account created. Next, submit your WIOA application.',
  WIOA_APPLICATION_SUBMITTED:
    'Application submitted. Upload any remaining required documents below.',
  DOCUMENTS_PENDING: 'Upload the required documents below to continue your case.',
  DOCUMENTS_SUBMITTED:
    'All documents submitted — staff will review them and schedule your intake appointment.',
  INTAKE_APPOINTMENT_SCHEDULED:
    'Your intake appointment is scheduled — check the appointment details below.',
  ELIGIBILITY_UNDER_REVIEW: 'Your eligibility is under review by your workforce office.',
  WIOA_ELIGIBLE: "You're WIOA eligible! Pick a course to request training funding.",
  CLOSED_INELIGIBLE: 'This case is closed. Contact NFCAP staff with any questions.',
};

/** Statuses staff can select as the next transition from a given eligibility status — linear, one
 * step forward, except CLOSED_INELIGIBLE which is reachable from any open status
 * (docs/build/WIOA_BUILD_WORKFLOW.md "Open decisions"). */
export function nextEligibilityStatusOptions(
  current: WioaEligibilityStatus,
): WioaEligibilityStatus[] {
  if (current === 'CLOSED_INELIGIBLE' || current === 'WIOA_ELIGIBLE') return [];
  const idx = WIOA_ELIGIBILITY_STATUS_ORDER.indexOf(current);
  const forward = WIOA_ELIGIBILITY_STATUS_ORDER[idx + 1];
  const options: WioaEligibilityStatus[] = [];
  if (forward && forward !== 'CLOSED_INELIGIBLE') options.push(forward);
  options.push('CLOSED_INELIGIBLE');
  return options;
}

/** Constrained dropdown options for `WioaCase.orientationOutcome` (coordinator eligibility
 * stepper, 2026-12-01) — a free-text column with a UI-level enum, same pattern as
 * `FundingPipelineCard`'s `APPROVAL_STATUS_OPTIONS`. Only the first two actually let the case
 * continue past `ORIENTATION_COMPLETED`; `ORIENTATION_OUTCOME_OPTIONS` holds all four shown in
 * the dropdown. */
export const ORIENTATION_ATTENDED_OUTCOMES = ['Attended in person', 'Attended virtually'];
export const ORIENTATION_OUTCOME_OPTIONS = [
  ...ORIENTATION_ATTENDED_OUTCOMES,
  'No-show',
  'Rescheduled',
];

/** Proactive mirror of the data-dependent prerequisite gates in `advanceWioaEligibilityStatus`
 * (`src/lib/actions/wioa.ts`'s `WIOA_ELIGIBLE` document-acceptance check and `DOCUMENTS_SUBMITTED`
 * document-upload check) — read from data `CurrentStatusCard` already has, so it can
 * disable/annotate the option before Save instead of only rejecting after
 * (docs/plans/coordinator-status-gating-kickoff.md, Finding 1). Returns `null` for every status
 * with no such gate today; a future status that grows its own prerequisite gets a new case here,
 * not a dropdown-rendering rewrite. Keep in sync with the server-side checks this mirrors — this
 * does not replace them, only previews them.
 *
 * `pendingFields` carries the not-yet-saved `orientationOutcome`/`calJobsAccountId` the
 * coordinator is currently typing into the inline continue card (2026-12-01 eligibility stepper
 * redesign) — these two gates are read from in-progress form state, not from `documents` like the
 * other two, so they're optional and only checked when passed. */
export function getEligibilityBlockReason(
  documents: Pick<WioaDocumentRecord, 'status' | 'requirementName'>[],
  status: WioaEligibilityStatus,
  pendingFields?: { orientationOutcome?: string | null; calJobsAccountId?: string | null },
): string | null {
  if (status === 'ORIENTATION_COMPLETED') {
    const outcome = pendingFields?.orientationOutcome;
    if (!outcome) return 'Record the orientation outcome to continue.';
    if (!ORIENTATION_ATTENDED_OUTCOMES.includes(outcome)) {
      return `Orientation outcome is "${outcome}" — the learner must attend before this case can advance.`;
    }
    return null;
  }

  if (status === 'CALJOBS_COMPLETED') {
    if (!pendingFields?.calJobsAccountId?.trim()) {
      return 'Record the CalJOBS account ID to continue.';
    }
    return null;
  }

  if (status === 'DOCUMENTS_SUBMITTED') {
    // A case must not reach "Documents Submitted" while a required document is still MISSING —
    // UPLOADED/UNDER_REVIEW/ACCEPTED/REJECTED all mean the learner has actually submitted
    // something (even a rejected one), so only MISSING blocks this transition.
    const missing = documents.filter((d) => d.status === 'MISSING');
    if (missing.length === 0) return null;
    return missing.length === 1
      ? `1 document still hasn't been uploaded: ${missing[0].requirementName}.`
      : `${missing.length} documents still haven't been uploaded: ${missing
          .map((d) => d.requirementName)
          .join(', ')}.`;
  }

  if (status !== 'WIOA_ELIGIBLE') return null;
  const unresolved = documents.filter(
    (d) => d.status !== 'ACCEPTED' && d.status !== 'NOT_APPLICABLE',
  );
  if (unresolved.length === 0) return null;
  return unresolved.length === 1
    ? `1 document still needs to be accepted: ${unresolved[0].requirementName}.`
    : `${unresolved.length} documents still need to be accepted: ${unresolved
        .map((d) => d.requirementName)
        .join(', ')}.`;
}

/** Next-step guidance text for Coordinator/Partner Staff's own case view (`WioaCaseDetailView.tsx`)
 * — found 2026-12-01: that view was reusing `WIOA_ELIGIBILITY_STATUS_NEXT_STEP` above verbatim,
 * which is written in the learner's own voice ("your case", "we match you," "Upload your
 * documents below") and reads as if staff were the one being told to upload their own documents.
 * Same statuses, staff-facing phrasing — describes what the *learner* is doing/needs, not an
 * instruction to the person reading it. */
export const WIOA_ELIGIBILITY_STATUS_STAFF_NEXT_STEP: Record<WioaEligibilityStatus, string> = {
  REGISTERED: 'Learner profile is set up — next, match them to a workforce board.',
  WORKFORCE_BOARD_MATCHED:
    'Matched to a workforce board — waiting on the learner to send outreach to open their case.',
  INITIAL_CONTACT_SENT:
    "Learner's outreach email has been sent. Waiting to hear back from the workforce office.",
  AWAITING_RESPONSE:
    'Waiting to hear back from the workforce office. Learner can upload documents while they wait.',
  ORIENTATION_SCHEDULED: 'Orientation is scheduled — check the appointment details below.',
  ORIENTATION_COMPLETED:
    'Orientation complete. Learner should create a CalJOBS account next, if they haven’t already.',
  CALJOBS_COMPLETED: 'CalJOBS account created. Learner should submit their WIOA application next.',
  WIOA_APPLICATION_SUBMITTED:
    'Application submitted. Learner should upload any remaining required documents below.',
  DOCUMENTS_PENDING: 'Waiting on the learner to upload the required documents below.',
  DOCUMENTS_SUBMITTED:
    'All documents submitted — review them and schedule the intake appointment.',
  INTAKE_APPOINTMENT_SCHEDULED:
    'Intake appointment is scheduled — check the appointment details below.',
  ELIGIBILITY_UNDER_REVIEW: 'Eligibility is under review.',
  WIOA_ELIGIBLE: 'Learner is WIOA eligible. They can now request training funding for a course.',
  CLOSED_INELIGIBLE: 'This case is closed.',
};

/// Funding/tuition pipeline (spec Section 14) — per course, only reachable once the learner's
/// master case is WIOA_ELIGIBLE.
export const WIOA_FUNDING_STATUS_ORDER: WioaFundingStatus[] = [
  'ETPL_TRAINING_REQUESTED',
  'TRAINING_AUTHORIZATION_PENDING',
  'TUITION_APPROVED',
  'APPRENTICESHIP_ENROLLMENT_COMPLETE',
  'FUNDING_DECLINED',
];

export const WIOA_FUNDING_STATUS_LABEL: Record<WioaFundingStatus, string> = {
  ETPL_TRAINING_REQUESTED: 'ETPL Training Requested',
  TRAINING_AUTHORIZATION_PENDING: 'Training Authorization Pending',
  TUITION_APPROVED: 'Tuition Approved',
  APPRENTICESHIP_ENROLLMENT_COMPLETE: 'Apprenticeship Enrollment Complete',
  FUNDING_DECLINED: 'Funding Declined',
};

export const WIOA_FUNDING_STATUS_NEXT_STEP: Record<WioaFundingStatus, string> = {
  ETPL_TRAINING_REQUESTED: 'Training funding has been requested for this course.',
  TRAINING_AUTHORIZATION_PENDING: 'Your training authorization is pending approval.',
  TUITION_APPROVED: 'Tuition approved! This course is now unlocked.',
  APPRENTICESHIP_ENROLLMENT_COMPLETE: 'Enrollment complete — this funding request is closed.',
  FUNDING_DECLINED: 'Funding was not approved for this course. Contact NFCAP staff with questions.',
};

/** The fields `getFundingStatusBlockReason` needs to check a target funding stage against —
 * a narrow view of `WioaFundingRecord` (`src/lib/data/wioa.ts`), kept here so this file doesn't
 * depend on a data-layer export for something that isn't itself a data fetch. */
export type WioaFundingStageFields = {
  trainingProgram?: string | null;
  etplProviderConfirmed?: boolean | null;
  requestedAmount?: number | null;
  submittedAt?: Date | string | null;
  caseManagerNotifiedAt?: Date | string | null;
  fundingReviewStatus?: string | null;
  itaIssuedAt?: Date | string | null;
  approvedAmount?: number | null;
  approvalDate?: Date | string | null;
  trainingStartDate?: Date | string | null;
};

/** Proactive + server-side gate for `FundingPipelineCard`/`advanceWioaFundingStatus` — found
 * missing 2026-11-29 (docs/plans/coordinator-status-gating-kickoff.md, "funding gate" follow-up):
 * the funding-status pipeline could previously advance to any reachable stage regardless of
 * whether that stage's own fields (tracked by `getFundingSequencingBlockReason` above) had
 * actually been filled in — e.g. reaching "Tuition Approved" while ITA issued/approved amount/
 * approval date were all still empty. One function, called from both the dropdown (to
 * disable/annotate the option before Save) and the server action (to reject it after), same
 * one-source-of-truth shape as `getEligibilityBlockReason` and `getFundingSequencingBlockReason` —
 * keep this in sync with both call sites rather than duplicating the checks.
 *
 * Widened 2026-11-30 (user decision, hard-required): the spec's own "8 milestones" list
 * (docs/wioa/WIOA_INTEGRATION_PLAN.md:157) put 5 fields — Training program, ETPL provider
 * confirmed, Requested amount, Case manager notified, Funding review status — on the same footing
 * as the fields already gated here, but nothing enforced them; a case could reach Training
 * Authorization Pending or Tuition Approved while they stayed permanently empty, with no UI path
 * left to ever set them (the whole-form Edit that used to be the only way in was removed the same
 * day). Mapped onto the 4-stage pipeline per the spec's own ordering: ETPL provider confirmation,
 * the training program name, and the requested amount are decided before the request is even
 * submitted, so they gate the same transition `submittedAt` already does; case manager
 * notification and funding review happen during the board's review window, the same window ITA
 * issuance does. */
export function getFundingStatusBlockReason(
  funding: WioaFundingStageFields | null | undefined,
  status: WioaFundingStatus,
): string | null {
  switch (status) {
    case 'TRAINING_AUTHORIZATION_PENDING': {
      const missing: string[] = [];
      if (!funding?.trainingProgram) missing.push('Training program');
      if (!funding?.etplProviderConfirmed) missing.push('ETPL provider confirmed');
      if (funding?.requestedAmount == null) missing.push('Requested amount');
      if (!funding?.submittedAt) missing.push('Request submitted at');
      if (missing.length === 0) return null;
      return missing.length === 1
        ? `${missing[0]} still needs to be recorded before advancing to Training Authorization Pending.`
        : `${missing.join(', ')} still need to be recorded before advancing to Training Authorization Pending.`;
    }
    case 'TUITION_APPROVED': {
      const missing: string[] = [];
      if (!funding?.caseManagerNotifiedAt) missing.push('Case manager notified at');
      if (!funding?.fundingReviewStatus) missing.push('Funding review status');
      if (!funding?.itaIssuedAt) missing.push('ITA issued at');
      if (funding?.approvedAmount == null) missing.push('Approved amount');
      if (!funding?.approvalDate) missing.push('Approval date');
      if (missing.length === 0) return null;
      return missing.length === 1
        ? `${missing[0]} still needs to be recorded before advancing to Tuition Approved.`
        : `${missing.join(', ')} still need to be recorded before advancing to Tuition Approved.`;
    }
    case 'APPRENTICESHIP_ENROLLMENT_COMPLETE':
      if (!funding?.trainingStartDate) {
        return 'Record the training start date before advancing to Apprenticeship Enrollment Complete.';
      }
      return null;
    default:
      return null;
  }
}

export function nextFundingStatusOptions(current: WioaFundingStatus): WioaFundingStatus[] {
  if (current === 'FUNDING_DECLINED' || current === 'APPRENTICESHIP_ENROLLMENT_COMPLETE') return [];
  const idx = WIOA_FUNDING_STATUS_ORDER.indexOf(current);
  const forward = WIOA_FUNDING_STATUS_ORDER[idx + 1];
  const options: WioaFundingStatus[] = [];
  if (forward && forward !== 'FUNDING_DECLINED') options.push(forward);
  options.push('FUNDING_DECLINED');
  return options;
}

/// Back-compat aliases (eligibility side) for UI call sites not yet reworked for the full
/// master/course split (docs/plans/wioa-spec-alignment-kickoff.md #1) — a real UX pass (per
/// DEV-APPROACH.md's mockup-first gate) still needs to separate eligibility vs. funding-stage
/// controls in the Coordinator/Partner case views; these aliases only keep the app compiling and
/// showing the eligibility side correctly in the meantime.
export const WIOA_STATUS_LABEL = WIOA_ELIGIBILITY_STATUS_LABEL;
export const WIOA_STATUS_PHASE = WIOA_ELIGIBILITY_STATUS_PHASE;
export const WIOA_STATUS_NEXT_STEP = WIOA_ELIGIBILITY_STATUS_NEXT_STEP;
export const nextStatusOptions = nextEligibilityStatusOptions;

/** The fields `getFundingSequencingBlockReason` needs — a subset of `WioaFundingFields`
 * (`src/lib/actions/wioa.ts`), kept as its own narrow type here so this file doesn't depend on an
 * action-file export for something that isn't itself a server action. */
export type WioaFundingSequencingFields = {
  submittedAt?: string;
  itaIssuedAt?: string;
  approvedAmount?: number;
  approvalDate?: string;
  trainingStartDate?: string;
  authorizationStatus?: string;
};

/** Funding Approval Sequencing Fix (docs/client/NFCAP_LMS_Feature_Detail_Client.md: "Prevent
 * funding paperwork from being completed earlier in the process than it logically should be") —
 * the single source of truth for this rule, called by both `updateWioaFunding`
 * (`src/lib/actions/wioa.ts`, which throws on a non-null result) and `FundingDetailsSection`
 * (`src/components/wioa/WioaCaseDetailView.tsx`), which disables the gated fields and the Save
 * button before the coordinator can hit the same rejection after a round-trip
 * (docs/plans/coordinator-status-gating-kickoff.md, Finding 3). One function, not a mirrored copy
 * per CLAUDE.local.md #6's lesson about rules duplicated across readers drifting apart silently. */
export function getFundingSequencingBlockReason(
  fields: WioaFundingSequencingFields,
): string | null {
  const submittedAt = fields.submittedAt ? new Date(fields.submittedAt) : null;
  const itaIssuedAt = fields.itaIssuedAt ? new Date(fields.itaIssuedAt) : null;
  const approvalDate = fields.approvalDate ? new Date(fields.approvalDate) : null;
  const trainingStartDate = fields.trainingStartDate ? new Date(fields.trainingStartDate) : null;
  const hasAuthorizationData =
    itaIssuedAt != null ||
    fields.approvedAmount != null ||
    approvalDate != null ||
    trainingStartDate != null ||
    !!fields.authorizationStatus?.trim();

  if (hasAuthorizationData && !submittedAt) {
    return 'Record the ETPL funding request as submitted before filling in authorization details.';
  }
  if ((fields.approvedAmount != null || approvalDate) && !itaIssuedAt) {
    return 'Record the ITA issue date before the approved amount or approval date.';
  }
  if (trainingStartDate && !approvalDate) {
    return 'Record the approval date before a training start date.';
  }
  if (itaIssuedAt && submittedAt && itaIssuedAt < submittedAt) {
    return 'ITA issue date cannot be before the request submission date.';
  }
  if (approvalDate && itaIssuedAt && approvalDate < itaIssuedAt) {
    return 'Approval date cannot be before the ITA issue date.';
  }
  if (trainingStartDate && approvalDate && trainingStartDate < approvalDate) {
    return 'Training start date cannot be before the approval date.';
  }
  return null;
}

/** Who has to act next at each eligibility status — drives the "Waiting on / Your turn" band at the
 * top of the coordinator's current-status card. `Coordinator` = the viewer's own turn. */
export const WIOA_ELIGIBILITY_STATUS_OWNER: Record<
  WioaEligibilityStatus,
  'Coordinator' | 'Learner' | 'Workforce board'
> = {
  REGISTERED: 'Coordinator',
  WORKFORCE_BOARD_MATCHED: 'Learner',
  INITIAL_CONTACT_SENT: 'Workforce board',
  AWAITING_RESPONSE: 'Workforce board',
  ORIENTATION_SCHEDULED: 'Learner',
  ORIENTATION_COMPLETED: 'Learner',
  CALJOBS_COMPLETED: 'Learner',
  WIOA_APPLICATION_SUBMITTED: 'Learner',
  DOCUMENTS_PENDING: 'Learner',
  DOCUMENTS_SUBMITTED: 'Coordinator',
  INTAKE_APPOINTMENT_SCHEDULED: 'Workforce board',
  ELIGIBILITY_UNDER_REVIEW: 'Coordinator',
  WIOA_ELIGIBLE: 'Learner',
  CLOSED_INELIGIBLE: 'Coordinator',
};
