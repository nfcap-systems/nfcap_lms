'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { showActionError } from '@/lib/toast';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Textarea,
} from '@/components/ui';
import {
  Select as RadixSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { Icon } from '@/components/icons';
import { Dialog } from '@/components/ui/Dialog';
import { updateWioaProfile, sendWioaOutreach, requestCourseFunding } from '@/lib/actions/wioa';
import { fillWioaEmailTemplate } from '@/lib/wioa/email-template';
import { timeAgo } from '@/lib/time-ago';
import type {
  LearnerProfile,
  WioaCommunicationRecord,
  WioaCaseRecord,
  WioaCourseFundingRecord,
  WioaBoardDocumentRequirement,
} from '@/lib/data/wioa';
import {
  WIOA_FUNDING_STATUS_LABEL,
  WIOA_FUNDING_STATUS_NEXT_STEP,
  WIOA_FUNDING_STATUS_ORDER,
} from '@/lib/wioa/status';
import type { WioaEmailTemplateRecord } from '@/lib/data/wioa-email-template';
import type { MatchedOffice } from '@/lib/wioa/matching';
import { WioaStatusSummary, WioaCaseDocuments, WioaCaseAppointments } from './WioaCaseFeed';

export function FundingView({
  profile,
  match,
  restrictedCourses,
  communications,
  cases,
  fundingRequests,
  learnerName,
  learnerEmail,
  emailTemplate,
  preCaseRequirements,
}: {
  profile: LearnerProfile | null;
  match: MatchedOffice | null;
  restrictedCourses: { id: string; title: string }[];
  communications: WioaCommunicationRecord[];
  cases: WioaCaseRecord[];
  fundingRequests: WioaCourseFundingRecord[];
  learnerName: string;
  learnerEmail: string;
  emailTemplate: WioaEmailTemplateRecord;
  /** Personalized, board-matched requirements shown before any case exists — see
   * getApplicableDocumentRequirements. Empty when there's no board match yet. */
  preCaseRequirements: WioaBoardDocumentRequirement[];
}) {
  if (!profile || profile.fundingSource !== 'WIOA_PENDING' || !profile.zip) {
    return <AddressCapture profile={profile} />;
  }

  if (!match) {
    return <NoMatchCard profile={profile} />;
  }

  return (
    <MatchedOfficeView
      match={match}
      restrictedCourses={restrictedCourses}
      communications={communications}
      cases={cases}
      fundingRequests={fundingRequests}
      learnerName={learnerName}
      learnerEmail={learnerEmail}
      city={profile.city ?? ''}
      zip={profile.zip}
      mobilePhone={profile.mobilePhone ?? ''}
      trainingApprenticeshipInterest={profile.trainingApprenticeshipInterest ?? ''}
      emailTemplate={emailTemplate}
      preCaseRequirements={preCaseRequirements}
    />
  );
}

function fundingFormatDate(d: Date) {
  // Fixed locale, not `undefined` — see the matching note on WioaCaseFeed.tsx's `formatDate`.
  return new Date(d).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Per-phase timeline for one course's funding request — same pattern as WioaCaseFeed's
 * eligibility timeline, over WIOA_FUNDING_STATUS_ORDER instead of the eligibility phases
 * (docs/build/PHASE_5_PROGRESS.md "Funding Progress Transparency" — a per-phase timeline with
 * dates, not just a current-status badge). FUNDING_DECLINED is terminal, not part of the normal
 * forward sequence, same treatment as CLOSED_INELIGIBLE on the eligibility side. */
function FundingRequestTimeline({ request }: { request: WioaCourseFundingRecord }) {
  const sequence = WIOA_FUNDING_STATUS_ORDER.filter((s) => s !== 'FUNDING_DECLINED');
  const phaseIndex =
    request.status === 'FUNDING_DECLINED'
      ? request.fundingStatusHistory.reduce((max, h) => {
          const idx = sequence.indexOf(h.status as (typeof sequence)[number]);
          return idx > max ? idx : max;
        }, -1)
      : sequence.indexOf(request.status as (typeof sequence)[number]);
  const dateFor = (status: (typeof sequence)[number]) =>
    request.fundingStatusHistory.find((h) => h.status === status)?.changedAt ?? null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--nfcap-border)] p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-[var(--ink)]">{request.courseTitle}</p>
        {request.status === 'FUNDING_DECLINED' ? (
          <Badge tone="danger">Funding declined</Badge>
        ) : (
          <Badge tone={request.status === 'TUITION_APPROVED' ? 'success' : 'info'}>
            {WIOA_FUNDING_STATUS_LABEL[request.status]}
          </Badge>
        )}
      </div>
      <div className="tl">
        {sequence.map((status, i) => {
          const state = i < phaseIndex ? 'done' : i === phaseIndex ? 'current' : 'future';
          const date = state === 'done' ? dateFor(status) : null;
          return (
            <div key={status} className={`tlrow ${state}`}>
              <div className="tldot" />
              <div className="tl-status">{WIOA_FUNDING_STATUS_LABEL[status]}</div>
              {state === 'current' ? (
                <div className="tl-meta">{WIOA_FUNDING_STATUS_NEXT_STEP[request.status]}</div>
              ) : (
                date && <div className="tl-meta">{fundingFormatDate(date)}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Once the learner's master case is WIOA_ELIGIBLE, they pick a course to request funding for —
 * a funding request is its own, independent per-course record (docs/plans/wioa-spec-alignment-
 * kickoff.md #1). Shown below the eligibility status card, not before it. */
function FundingRequestsCard({
  restrictedCourses,
  fundingRequests,
}: {
  restrictedCourses: { id: string; title: string }[];
  fundingRequests: WioaCourseFundingRecord[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selectedCourseId, setSelectedCourseId] = useState('');

  const requestedCourseIds = new Set(fundingRequests.map((f) => f.courseId));
  const availableCourses = restrictedCourses.filter((c) => !requestedCourseIds.has(c.id));

  function request() {
    if (!selectedCourseId) return;
    startTransition(async () => {
      const result = await requestCourseFunding(selectedCourseId);
      if (result.ok) {
        setSelectedCourseId('');
        router.refresh();
      } else {
        showActionError(result.error);
      }
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-col items-start gap-1.5">
        <Badge tone="info">Step 2 of 2 — Request course funding</Badge>
        <CardTitle>Course funding requests</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fundingRequests.length > 0 && (
          <div className="flex flex-col gap-3">
            {fundingRequests.map((f) => (
              <FundingRequestTimeline key={f.id} request={f} />
            ))}
          </div>
        )}

        {availableCourses.length > 0 ? (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Request funding for" htmlFor="fundingCourseId">
              {/* Was the plain native-wrapped `@/components/ui` Select — every other dropdown in
                  the WIOA UI (WioaCaseDetailView.tsx) migrated to this Radix-based one already;
                  this one just got missed (found 2026-12-01). */}
              <RadixSelect value={selectedCourseId} onValueChange={setSelectedCourseId}>
                <SelectTrigger id="fundingCourseId" className="w-64">
                  <SelectValue placeholder="Select a course" />
                </SelectTrigger>
                <SelectContent>
                  {availableCourses.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </RadixSelect>
            </Field>
            <Button onClick={request} disabled={!selectedCourseId || pending}>
              {pending ? 'Submitting…' : 'Request funding'}
            </Button>
          </div>
        ) : (
          fundingRequests.length === 0 && (
            <p className="text-sm text-[var(--ink-muted)]">No restricted courses available.</p>
          )
        )}
      </CardContent>
    </Card>
  );
}

/** Gap 2 fix (project_wioa_stage_deploy_verified_2026-11-30 — "no way to edit a learner's ZIP
 * after signup"): a learner whose ZIP didn't match any workforce board had no path back to the
 * address form. Reopens the existing AddressCapture form in place rather than a new write path —
 * updateWioaProfile already upserts, so submitting a corrected ZIP that now matches re-renders
 * MatchedOfficeView on refresh. */
function NoMatchCard({ profile }: { profile: LearnerProfile }) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return <AddressCapture profile={profile} />;
  }

  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 py-8">
        <Badge tone="info">No office matched yet</Badge>
        <p className="text-sm text-[var(--ink-muted)]">
          We couldn&apos;t automatically match ZIP code <strong>{profile.zip}</strong> to a
          workforce board. NFCAP staff will review your address and assign your office by hand —
          check back here soon, or reach out to NFCAP directly.
        </p>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          Edit address
        </Button>
      </CardContent>
    </Card>
  );
}

function AddressCapture({ profile }: { profile: LearnerProfile | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Start the WIOA process</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-sm text-[var(--ink-muted)]">
          Enter your address so we can match you to your local workforce board. These details are
          only used for WIOA routing.
        </p>
        <form
          action={(formData) =>
            startTransition(async () => {
              const result = await updateWioaProfile(formData);
              if (result.ok) {
                router.refresh();
              } else {
                showActionError(result.error);
              }
            })
          }
          className="flex flex-col gap-4"
        >
          <Field label="Street address" htmlFor="streetAddress">
            <Input
              id="streetAddress"
              name="streetAddress"
              defaultValue={profile?.streetAddress ?? ''}
              required
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="City" htmlFor="city">
              <Input id="city" name="city" defaultValue={profile?.city ?? ''} required />
            </Field>
            <Field label="State" htmlFor="state">
              <Input id="state" name="state" defaultValue={profile?.state ?? 'CA'} required />
            </Field>
            <Field label="ZIP code" htmlFor="zip">
              <Input
                id="zip"
                name="zip"
                inputMode="numeric"
                pattern="[0-9]{5}"
                defaultValue={profile?.zip ?? ''}
                required
              />
            </Field>
          </div>
          <Field label="Mobile phone" htmlFor="mobilePhone">
            <Input
              id="mobilePhone"
              name="mobilePhone"
              type="tel"
              defaultValue={profile?.mobilePhone ?? ''}
              required
            />
          </Field>
          <Field label="Employment status" htmlFor="employmentStatus">
            {/* Was the plain native-wrapped `@/components/ui` Select, same inconsistency as the
                course-funding dropdown above (found 2026-12-01). Radix's `Select` Root keeps the
                same uncontrolled `name`/`defaultValue` pattern this native `<form action={...}>`
                relies on — it renders its own hidden native `<select>` under the hood for form
                bubbling, so `updateWioaProfile`'s `FormData` read needs no change. */}
            <RadixSelect name="employmentStatus" defaultValue={profile?.employmentStatus ?? undefined}>
              <SelectTrigger id="employmentStatus" className="w-full">
                <SelectValue placeholder="Select one" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Unemployed">Unemployed</SelectItem>
                <SelectItem value="Employed part-time">Employed part-time</SelectItem>
                <SelectItem value="Employed full-time">Employed full-time</SelectItem>
                <SelectItem value="Not in labor force">Not in labor force</SelectItem>
              </SelectContent>
            </RadixSelect>
          </Field>
          <Field
            label="Unemployment insurance status"
            htmlFor="unemploymentInsuranceStatus"
            hint="Have you filed for, received, or exhausted UI in the last 6 months?"
          >
            <RadixSelect
              name="unemploymentInsuranceStatus"
              defaultValue={profile?.unemploymentInsuranceStatus ?? undefined}
            >
              <SelectTrigger id="unemploymentInsuranceStatus" className="w-full">
                <SelectValue placeholder="Select one" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Currently receiving">Currently receiving</SelectItem>
                <SelectItem value="Filed, awaiting decision">Filed, awaiting decision</SelectItem>
                <SelectItem value="Exhausted in last 6 months">
                  Exhausted in last 6 months
                </SelectItem>
                <SelectItem value="Not applicable">Not applicable</SelectItem>
              </SelectContent>
            </RadixSelect>
          </Field>
          <Field
            label="Training / apprenticeship interest"
            htmlFor="trainingApprenticeshipInterest"
          >
            <Input
              id="trainingApprenticeshipInterest"
              name="trainingApprenticeshipInterest"
              defaultValue={profile?.trainingApprenticeshipInterest ?? ''}
              required
            />
          </Field>
          <Field label="Date of birth" htmlFor="dateOfBirth">
            <Input
              id="dateOfBirth"
              name="dateOfBirth"
              type="date"
              defaultValue={
                profile?.dateOfBirth ? profile.dateOfBirth.toISOString().slice(0, 10) : ''
              }
              required
            />
          </Field>
          <Button type="submit" disabled={pending}>
            {pending ? 'Matching…' : 'Find my workforce board'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function MatchedOfficeView({
  match,
  restrictedCourses,
  communications,
  cases,
  fundingRequests,
  learnerName,
  learnerEmail,
  city,
  zip,
  mobilePhone,
  trainingApprenticeshipInterest,
  emailTemplate,
  preCaseRequirements,
}: {
  match: MatchedOffice;
  restrictedCourses: { id: string; title: string }[];
  communications: WioaCommunicationRecord[];
  cases: WioaCaseRecord[];
  fundingRequests: WioaCourseFundingRecord[];
  learnerName: string;
  learnerEmail: string;
  city: string;
  zip: string;
  mobilePhone: string;
  trainingApprenticeshipInterest: string;
  emailTemplate: WioaEmailTemplateRecord;
  preCaseRequirements: WioaBoardDocumentRequirement[];
}) {
  // The learner now has one course-less master case, not one per course
  // (docs/plans/wioa-spec-alignment-kickoff.md #1). Which course they'll eventually request
  // funding for is a Step 2 decision, made only once eligible (FundingRequestsCard below) — this
  // screen used to also ask the learner to pick a course here, which both implied a funding
  // commitment that hadn't happened yet and had no real effect (see temp_ss/mockups/
  // funding-step-clarity-comparison.html, Option B). The outreach email now personalizes itself
  // from the learner's own stated training interest (captured at WIOA signup/profile) instead.
  const activeCase = cases.find((c) => !c.closedAt);
  const [emailOpen, setEmailOpen] = useState(false);
  const [requirementsOpen, setRequirementsOpen] = useState(false);
  const [subject, setSubject] = useState(emailTemplate.subject);
  const [body, setBody] = useState('');
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const courseTitle = trainingApprenticeshipInterest || 'apprenticeship training';
  const recipient = match.contact?.email ?? match.board.email;

  // Case A #3 (resend half, docs/plans/outreach-resend-confirm-kickoff.md) — standard CRM pattern
  // (Salesforce/HubSpot/Intercom/Front, confirmed with the user): never hard-block a repeat send,
  // always surface "last sent" near the action, confirm (not block) only on a rapid repeat. The
  // existing backend rate limit (enforceRateLimit, src/lib/actions/wioa.ts) stays as the safety
  // net; this is purely the UX layer on top of it. No new data — `communications` already carries
  // full send history.
  const lastEmailSentAt: Date | undefined = communications
    .filter((c) => c.channel === 'EMAIL' && c.status !== 'FAILED')
    .map((c) => c.sentAt)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const [isRapidRepeat, setIsRapidRepeat] = useState(false);

  function openEmailDialog() {
    // 4 hours is a first-pass guess (not derived from anything in this codebase), flagged as
    // adjustable copy, not locked — same caveat the kickoff doc itself carries. Computed here,
    // not at render time, since `Date.now()` in a component body is an impure render call.
    const RAPID_REPEAT_WINDOW_MS = 4 * 60 * 60 * 1000;
    setIsRapidRepeat(
      Boolean(lastEmailSentAt && Date.now() - lastEmailSentAt.getTime() < RAPID_REPEAT_WINDOW_MS),
    );
    const placeholders = {
      learnerName,
      city,
      zip,
      courseTitle,
      learnerEmail,
      learnerPhone: mobilePhone,
    };
    setSubject(fillWioaEmailTemplate(emailTemplate.subject, placeholders));
    setBody(fillWioaEmailTemplate(emailTemplate.body, placeholders));
    setEmailOpen(true);
  }

  function confirmSend() {
    startTransition(async () => {
      const result = await sendWioaOutreach(match.contact?.id ?? null, recipient, subject, body);
      if (result.ok) {
        // Found 2026-12-01: the failure path already toasts (showActionError below) but success
        // silently closed the dialog and refreshed — a real send looked identical to nothing
        // happening unless you noticed the Outreach log update yourself.
        toast.success('Email sent to your case manager');
        setEmailOpen(false);
        router.refresh();
      } else {
        // Dialog stays open (unlike the success path) so the learner can retry without
        // re-filling the form — a failed send must not look identical to a successful one.
        showActionError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {activeCase && (
        <WioaStatusSummary wioaCase={activeCase} fundingRequests={fundingRequests} />
      )}

      {/* Left: everything actionable (contact the office, upload documents, request funding).
          Right: read-only logs (appointments, outreach history) — sticky so it stays in view
          once the taller left column scrolls past it. Eligibility status above stays full width
          by design, not part of this split. */}
      <div className="fundinggrid">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Your matched workforce office</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div>
                <p className="text-sm font-medium text-[var(--ink)]">{match.board.name}</p>
                <p className="text-xs text-[var(--ink-muted)]">{match.board.address}</p>
                {match.ajcc && (
                  <p className="mt-1 text-xs text-[var(--ink-muted)]">
                    Career center: {match.ajcc.name} — {match.ajcc.address}
                  </p>
                )}
              </div>
              {match.contact && (
                <div className="rounded-lg border border-[var(--nfcap-border)] bg-[var(--surface-muted)] p-3">
                  <p className="text-sm font-medium text-[var(--ink)]">{match.contact.name}</p>
                  {match.contact.title && (
                    <p className="text-xs text-[var(--ink-muted)]">{match.contact.title}</p>
                  )}
                </div>
              )}

              {activeCase?.status !== 'WIOA_ELIGIBLE' && restrictedCourses.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-3 text-xs text-[var(--ink)]">
                  <Icon
                    name="alert-circle"
                    className="mt-0.5 size-3.5 shrink-0 text-[var(--accent)]"
                  />
                  <span>
                    You&apos;ll choose which course to request funding for once you&apos;re approved
                    as WIOA eligible — no need to pick one now.
                  </span>
                </div>
              )}

              <p className="reslist-section-label">Contact your case manager</p>
              <div className="mb-5 flex flex-wrap items-start gap-3">
                <div className="flex flex-col gap-1">
                  <Button onClick={openEmailDialog}>
                    <Icon name="mail" className="size-4" />
                    Email
                  </Button>
                  {lastEmailSentAt && (
                    <span className="text-xs text-[var(--ink-muted)]">
                      Last emailed {timeAgo(lastEmailSentAt.toISOString())}
                    </span>
                  )}
                </div>
                <a
                  href={`tel:${match.contact?.phone ?? match.board.phone}`}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-[var(--nfcap-border)] bg-transparent px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)]"
                >
                  <Icon name="phone" className="size-4" />
                  Call
                </a>
              </div>

              <p className="reslist-section-label">Helpful links</p>
              <div className="reslist">
                <button
                  type="button"
                  className="resrow w-full text-left"
                  onClick={() => setRequirementsOpen(true)}
                >
                  <span className="resrow-ic">
                    <Icon name="clipboard" className="size-4" />
                  </span>
                  <span className="resrow-mid">
                    <span className="resrow-t">View eligibility document requirements</span>
                    <span className="resrow-d">
                      See exactly which documents {match.board.name} needs before it will review
                      your case.
                    </span>
                  </span>
                  <Icon name="chevron-right" className="resrow-chev size-4" />
                </button>
                {match.board.orientationUrl && (
                  <a
                    href={match.board.orientationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="resrow"
                  >
                    <span className="resrow-ic">
                      <Icon name="clock" className="size-4" />
                    </span>
                    <span className="resrow-mid">
                      <span className="resrow-t">
                        Attend an orientation session
                        <span className="resrow-ext">External</span>
                      </span>
                      <span className="resrow-d">
                        {match.board.name} holds a short info session that&apos;s often required
                        before your case can move forward — opens the board&apos;s own scheduling
                        page.
                      </span>
                    </span>
                    <Icon name="external-link" className="resrow-chev size-4" />
                  </a>
                )}
                {match.board.applicationUrl && (
                  <a
                    href={match.board.applicationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="resrow"
                  >
                    <span className="resrow-ic">
                      <Icon name="arrow-right" className="size-4" />
                    </span>
                    <span className="resrow-mid">
                      <span className="resrow-t">
                        Apply directly with {match.board.name}
                        <span className="resrow-ext">External</span>
                      </span>
                      <span className="resrow-d">
                        Opens the board&apos;s own WIOA application portal, in case you&apos;d
                        rather apply there than wait on outreach.
                      </span>
                    </span>
                    <Icon name="external-link" className="resrow-chev size-4" />
                  </a>
                )}
              </div>
            </CardContent>
          </Card>

          {activeCase && <WioaCaseDocuments wioaCase={activeCase} />}

          {activeCase && activeCase.status !== 'WIOA_ELIGIBLE' && restrictedCourses.length > 0 && (
            <Card id="funding-section" className="border-dashed bg-[var(--surface-muted)]">
              <CardHeader className="flex flex-col items-start gap-1.5">
                <Badge tone="neutral" className="inline-flex items-center gap-1">
                  <Icon name="lock" className="size-3" />
                  Step 2 of 2 — Request course funding
                </Badge>
                <CardTitle className="text-[var(--ink-muted)]">Course funding requests</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-[var(--ink-muted)]">
                  Available once you&apos;re found WIOA eligible. Your Coordinator is reviewing your
                  eligibility now.
                </p>
              </CardContent>
            </Card>
          )}

          {activeCase?.status === 'WIOA_ELIGIBLE' && (
            <div id="funding-section">
              <FundingRequestsCard
                restrictedCourses={restrictedCourses}
                fundingRequests={fundingRequests}
              />
            </div>
          )}
        </div>

        <div className="fundingrail-sticky flex flex-col gap-6">
          {activeCase && <WioaCaseAppointments wioaCase={activeCase} />}

          {communications.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Outreach log</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {communications.map((c) => (
                  <div key={c.id} className="rounded-lg border border-[var(--nfcap-border)] p-3">
                    <div className="flex items-start justify-between gap-3">
                      {/* min-w-0 so this can actually shrink inside the flex row (a flex item's
                          default min-width is auto, i.e. its content's width, which otherwise
                          pushes the Badge out of the 312px rail); break-words so a no-space string
                          like an email address wraps instead of overflowing the card — found
                          2026-12-01 off a real recipient (tyler.nakamura@alamedawdb.example.gov)
                          running past the card's right edge. */}
                      <p className="min-w-0 text-sm font-medium break-words text-[var(--ink)]">
                        {c.channel === 'EMAIL' ? 'Email sent' : 'Call logged'} to {c.recipient}
                      </p>
                      <Badge tone={c.status === 'FAILED' ? 'danger' : 'success'}>
                        {c.status === 'FAILED' ? 'Failed' : 'Sent'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">
                      {/* Fixed locale, not `undefined` — this exact call produced a real, reproducible
                      hydration mismatch (confirmed 2026-11-30 in the dev server log: server
                      rendered "30 Nov 2026, 20:36", browser rendered "Nov 30, 2026, 8:36 PM"),
                      which broke this page's cacheComponents/PPR resumable tree right as the
                      learner opened the email dialog — see CLAUDE.local.md #11 for why that can
                      make a real Server Action error (e.g. from sendWioaOutreach) look like it
                      silently failed or show a meaningless generic error instead. */}
                      {new Date(c.sentAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Dialog
        open={emailOpen}
        onClose={() => setEmailOpen(false)}
        title="Review before sending"
        description={`To: ${recipient}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEmailOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmSend} disabled={pending}>
              {pending ? 'Sending…' : 'Confirm & Send'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {isRapidRepeat && lastEmailSentAt && (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--nfcap-border)] bg-[var(--surface-muted)] p-3 text-xs text-[var(--ink)]">
              <Icon
                name="alert-circle"
                className="mt-0.5 size-3.5 shrink-0 text-[var(--ink-muted)]"
              />
              <span>
                You emailed this contact {timeAgo(lastEmailSentAt.toISOString())} — send again?
              </span>
            </div>
          )}
          <Field label="Subject" htmlFor="subject">
            <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="Message" htmlFor="body">
            <Textarea
              id="body"
              rows={10}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="min-h-56"
            />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={requirementsOpen}
        onClose={() => setRequirementsOpen(false)}
        title="Documents you'll need"
        description={
          activeCase && activeCase.documents.length > 0
            ? `Tracked against your case — ${match.board.name}.`
            : `Personalized from your intake answers — ${match.board.name}. Start gathering these now; you don't need to contact your office first.`
        }
      >
        {activeCase && activeCase.documents.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {activeCase.documents.map((doc) => (
              <li key={doc.id}>
                <p className="text-sm font-medium text-[var(--ink)]">{doc.requirementName}</p>
                <p className="text-sm text-[var(--ink-muted)]">{doc.requirementDescription}</p>
              </li>
            ))}
          </ul>
        ) : preCaseRequirements.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {preCaseRequirements.map((req) => (
              <li key={req.id}>
                <p className="text-sm font-medium text-[var(--ink)]">{req.name}</p>
                <p className="text-sm text-[var(--ink-muted)]">{req.description}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">
            No document requirements are on file yet for {match.board.name}. Contact your office
            directly if you have questions about what to prepare.
          </p>
        )}
      </Dialog>
    </div>
  );
}
