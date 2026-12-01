'use client';

import { useRef, useState, useTransition } from 'react';
import type { DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ProgressBar,
  Spinner,
} from '@/components/ui';
import { Icon, type IconName } from '@/components/icons';
import {
  uploadWioaDocument,
  deleteWioaDocumentFile,
  getWioaDocumentVersionsForLearner,
  getWioaDocumentVersionUrlForLearner,
  getWioaDocumentUrlForLearner,
  type WioaDocumentVersionRecord,
} from '@/lib/actions/wioa';
import type { WioaCaseRecord, WioaCourseFundingRecord, WioaDocumentRecord } from '@/lib/data/wioa';
import {
  WIOA_STATUS_LABEL,
  WIOA_STATUS_PHASE,
  WIOA_STATUS_NEXT_STEP,
  WIOA_UI_PHASES,
} from '@/lib/wioa/status';

const docStatusTone: Record<
  WioaDocumentRecord['status'],
  'success' | 'pending' | 'info' | 'danger' | 'neutral'
> = {
  MISSING: 'neutral',
  UPLOADED: 'info',
  UNDER_REVIEW: 'pending',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  NOT_APPLICABLE: 'neutral',
};

const docStatusLabel: Record<WioaDocumentRecord['status'], string> = {
  MISSING: 'Not uploaded',
  UPLOADED: 'Uploaded',
  UNDER_REVIEW: 'Under review',
  ACCEPTED: 'Accepted',
  REJECTED: 'Needs resubmission',
  NOT_APPLICABLE: 'Not applicable',
};

/** Text-color counterpart to `docStatusTone`'s badge classes, for the status line inside the
 * file-row (temp_ss/mockups reference pattern: filename + colored status, not a second badge). */
const docStatusTextColor: Record<WioaDocumentRecord['status'], string> = {
  MISSING: 'var(--ink-muted)',
  UPLOADED: 'var(--nfcap-accent)',
  UNDER_REVIEW: 'var(--status-pending)',
  ACCEPTED: 'var(--status-complete)',
  REJECTED: 'var(--status-problem)',
  NOT_APPLICABLE: 'var(--ink-muted)',
};

/** Short badge text for a file's type, derived from its extension — matches the reference
 * design's "PDF"/"PNG" file-type chip. Falls back to "FILE" for anything unrecognized. */
function fileTypeBadge(fileName: string): string {
  const ext = fileName.split('.').pop()?.toUpperCase() ?? '';
  return ext.length > 0 && ext.length <= 4 ? ext : 'FILE';
}

function formatDate(d: Date) {
  // Fixed locale, not `undefined` — a server/client locale mismatch here produces a hydration
  // error (confirmed 2026-11-30: server rendered "30 Nov 2026, 20:36", browser rendered
  // "Nov 30, 2026, 8:36 PM"), which can in turn swallow a real Server Action error into a generic
  // one on this page (CLAUDE.local.md #11 — this page's tree shape varies with case data under
  // cacheComponents/PPR). Matches the 'en-US' convention already used elsewhere (e.g.
  // HomeView.tsx, LearnerProfileView.tsx).
  return new Date(d).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Icon for the "what to do next" card — a quick visual cue, not meant to cover every status
 * precisely (CLOSED_INELIGIBLE and WIOA_ELIGIBLE are the only ones that need to read distinctly
 * from "still in progress"). */
function nextActionIcon(status: WioaCaseRecord['status']): IconName {
  switch (status) {
    case 'INITIAL_CONTACT_SENT':
    case 'AWAITING_RESPONSE':
      return 'mail';
    case 'DOCUMENTS_PENDING':
    case 'WIOA_APPLICATION_SUBMITTED':
      return 'upload';
    case 'WIOA_ELIGIBLE':
      return 'check';
    case 'CLOSED_INELIGIBLE':
      return 'alert-circle';
    default:
      return 'clock';
  }
}

function phaseProgress(wioaCase: WioaCaseRecord) {
  // CLOSED_INELIGIBLE maps to the 'Closed' phase, which isn't one of WIOA_UI_PHASES' steps — fall
  // back to the furthest phase actually reached per statusHistory, so phases genuinely completed
  // before closure still render as done instead of every step going grey.
  const phaseIndex =
    wioaCase.status === 'CLOSED_INELIGIBLE'
      ? wioaCase.statusHistory.reduce((max, h) => {
          const idx = WIOA_UI_PHASES.indexOf(
            WIOA_STATUS_PHASE[h.status] as (typeof WIOA_UI_PHASES)[number],
          );
          return idx > max ? idx : max;
        }, -1)
      : WIOA_UI_PHASES.indexOf(
          WIOA_STATUS_PHASE[wioaCase.status] as (typeof WIOA_UI_PHASES)[number],
        );

  const phaseDate = (phase: (typeof WIOA_UI_PHASES)[number]) =>
    wioaCase.statusHistory.find((h) => WIOA_STATUS_PHASE[h.status] === phase)?.changedAt ?? null;

  return { phaseIndex, phaseDate };
}

/** All nodes of the unified tracker: the real eligibility phases (WIOA_UI_PHASES — 5 of them as
 * of the 2026-11-30 Eligibility Process/Review split) plus one synthetic trailing "Request
 * Funding" node representing stage 2. That node isn't part of WIOA_UI_PHASES itself — funding has
 * its own separate per-course status set (WIOA_FUNDING_STATUS_ORDER) — this is purely a stage
 * marker on the eligibility screen, same role the old step2 "Request Funding" node played. */
const UNIFIED_TRACKER_NODES = [...WIOA_UI_PHASES, 'Request Funding'] as const;

/** Leads the funding page (locked mockup: temp_ss/mockups/lrn10-funding-optionA-full-page-final.html,
 * recorded in docs/MOCKUP-INDEX.md's `LRN10-FundingStatus` row) — a plain-language "what to do
 * next" card ahead of any status detail, then ONE merged status card: a "Stage 1 / Stage 2" label
 * strip above a single tracker (the real `WIOA_UI_PHASES` timeline — 5 phases as of the
 * 2026-11-30 Eligibility Process/Review split — plus a synthetic trailing "Request Funding"
 * node), rather than two separately-styled rows stacked on top of each other.
 * "Request Funding" is a real anchor link to the `#funding-section` card FundingView.tsx renders
 * below, in both its locked and active states. */
export function WioaStatusSummary({
  wioaCase,
  fundingRequests = [],
}: {
  wioaCase: WioaCaseRecord;
  /** Course-level funding requests (2026-12-01) — without these this card only ever knew the
   * master eligibility case, so once a learner's course actually got funded/enrolled, "What to do
   * next" kept saying "You're WIOA eligible! Pick a course to request training funding," as if
   * nothing had happened yet, even with a course sitting at Apprenticeship Enrollment Complete.
   * Optional/defaulted so existing callers that don't have this data yet still compile. */
  fundingRequests?: WioaCourseFundingRecord[];
}) {
  const { phaseIndex, phaseDate } = phaseProgress(wioaCase);
  const isEligible = wioaCase.status === 'WIOA_ELIGIBLE';
  // Once eligible, all 4 eligibility phases read as done and the synthetic 5th node becomes
  // current — same `i < idx / i === idx / else future` formula covers every node, real or
  // synthetic, so there's no special-cased branch for the funding node below.
  const currentIndex = isEligible ? WIOA_UI_PHASES.length : phaseIndex;

  const fundedCourses = fundingRequests.filter(
    (f) => f.status === 'TUITION_APPROVED' || f.status === 'APPRENTICESHIP_ENROLLMENT_COMPLETE',
  );
  const hasFundedCourse = isEligible && fundedCourses.length > 0;
  const headline = hasFundedCourse
    ? fundedCourses.length === 1
      ? `Funded — ${fundedCourses[0].courseTitle}`
      : `Funded — ${fundedCourses.length} courses`
    : WIOA_STATUS_LABEL[wioaCase.status];
  const subtext = hasFundedCourse
    ? "You're funded and can start your training now. Want funding for another course too? Request it below."
    : WIOA_STATUS_NEXT_STEP[wioaCase.status];

  return (
    <div className="flex flex-col gap-6">
      <Card className="border-[var(--nfcap-accent)]">
        {/* Was a single column (icon+text, button stacked below) — on this full-width card that
            left a lot of dead space to the right of the text (found 2026-12-01). Now icon+text
            sits on the left and the action button is vertically centered on the right, using the
            card's full width instead of just the text column's. */}
        <CardContent className="flex items-center justify-between gap-4 py-5">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-[var(--nfcap-accent)] text-[var(--nfcap-accent-contrast)]">
              <Icon name={nextActionIcon(wioaCase.status)} className="size-4.5" />
            </div>
            <div className="min-w-0">
              <p className="mb-1 text-[11px] font-bold tracking-wide text-[var(--nfcap-accent)] uppercase">
                What to do next
              </p>
              <p className="mb-1 text-[15px] font-bold text-[var(--ink)]">{headline}</p>
              <p className="text-sm text-[var(--ink-muted)]">{subtext}</p>
            </div>
          </div>
          {isEligible ? (
            <a
              href="#funding-section"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[var(--nfcap-accent)] px-3.5 text-sm font-medium text-[var(--nfcap-accent-contrast)] transition-colors hover:bg-[var(--nfcap-accent-hover)]"
            >
              <Icon name="check" className="size-4" />
              {hasFundedCourse ? 'Request funding for another course' : 'Request funding'}
            </a>
          ) : (
            // Dynamic by actual document state (2026-12-01) — this used to say "Upload documents
            // now" for every non-eligible status, including once the learner had already uploaded
            // everything and nothing was left to act on (e.g. "Orientation Completed" with all
            // documents sitting at Under Review) — a stale CTA telling them to do something
            // they'd already done. MISSING/REJECTED is "something genuinely needs a file from the
            // learner"; anything else with documents present means there's nothing to upload, only
            // a status to check.
            (() => {
              const needsUpload = wioaCase.documents.some(
                (d) => d.status === 'MISSING' || d.status === 'REJECTED',
              );
              if (needsUpload) {
                return (
                  <a
                    href="#funding-documents"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[var(--nfcap-accent)] px-3.5 text-sm font-medium text-[var(--nfcap-accent-contrast)] transition-colors hover:bg-[var(--nfcap-accent-hover)]"
                  >
                    <Icon name="upload" className="size-4" />
                    Upload documents now
                  </a>
                );
              }
              if (wioaCase.documents.length > 0) {
                return (
                  <a
                    href="#funding-documents"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[var(--nfcap-border)] px-3.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--nfcap-accent)]"
                  >
                    <Icon name="clipboard" className="size-4" />
                    View document status
                  </a>
                );
              }
              return null;
            })()
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-0 pt-5">
          <div className="utrack-stagesplit">
            <span className={!isEligible ? 'on' : undefined}>Stage 1 — Confirm Eligibility</span>
            <span className={isEligible ? 'on' : undefined}>Stage 2 — Request Funding</span>
          </div>

          {wioaCase.status === 'CLOSED_INELIGIBLE' && (
            <Badge tone="danger" className="mb-4">
              Closed — ineligible
            </Badge>
          )}

          <div className="utrack">
            {UNIFIED_TRACKER_NODES.map((phase, i) => {
              const isFundingNode = i === WIOA_UI_PHASES.length;
              const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'future';
              const date =
                state === 'done' && !isFundingNode
                  ? phaseDate(phase as (typeof WIOA_UI_PHASES)[number])
                  : null;

              const sub =
                state === 'current'
                  ? isFundingNode
                    ? 'Ready'
                    : WIOA_STATUS_LABEL[wioaCase.status]
                  : state === 'done'
                    ? date
                      ? formatDate(date)
                      : 'Complete'
                    : isFundingNode
                      ? 'Not yet'
                      : null;

              const inner = (
                <>
                  <span className={`utrack-line-left ${state !== 'future' ? 'done' : ''}`} />
                  <span className={`utrack-line-right ${state === 'done' ? 'done' : ''}`} />
                  <div className={`utrack-dot ${state}`}>
                    {state === 'done' ? '✓' : state === 'current' ? '●' : i + 1}
                  </div>
                  <div className="utrack-lbl">{phase}</div>
                  {sub && <div className="utrack-sub">{sub}</div>}
                </>
              );

              return isFundingNode ? (
                <a key={phase} href="#funding-section" className={`utrack-node ${state}`}>
                  {inner}
                </a>
              ) : (
                <div key={phase} className={`utrack-node ${state}`}>
                  {inner}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/** The Documents half of the old combined Documents+Appointments card — split out 2026-12-01 so
 * the two can sit in different columns of /learner/funding's action-left/visual-right split
 * (Documents is the actionable one, upload/review; Appointments, below, is a read-only log).
 * Anchored at `#funding-documents` so the "what to do next" card's CTA and the browser back/
 * forward state both land here directly. */
export function WioaCaseDocuments({ wioaCase }: { wioaCase: WioaCaseRecord }) {
  // Accordion, not independent per-row state: only one document's drag-and-drop dropzone is
  // open at a time. Lifted here (was a local useState inside DocumentCard, so every row could
  // expand independently) because a learner with several rows open at once made the list
  // unreadably tall and it wasn't clear which dropzone a dropped file would land in.
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  if (wioaCase.documents.length === 0) return null;
  return (
    <Card id="funding-documents">
      <CardHeader>
        <CardTitle>Eligibility documents</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ProgressBar
          value={
            wioaCase.documents.filter(
              (d) => d.status === 'ACCEPTED' || d.status === 'NOT_APPLICABLE',
            ).length
          }
          max={wioaCase.documents.length}
          label="Documents accepted"
          showPercentage
        />
        {wioaCase.documents.map((doc) => (
          <DocumentCard
            key={doc.id}
            doc={doc}
            isExpanded={expandedDocId === doc.id}
            onExpand={() => setExpandedDocId(doc.id)}
            onCollapse={() => setExpandedDocId((cur) => (cur === doc.id ? null : cur))}
          />
        ))}
      </CardContent>
    </Card>
  );
}

/** The Appointments half of the old combined card — see the note on WioaCaseDocuments above.
 * Read-only (a log of what's been scheduled, "View all" just navigates to the full list), so it
 * lives in /learner/funding's right rail rather than alongside the actionable Documents card. */
export function WioaCaseAppointments({ wioaCase }: { wioaCase: WioaCaseRecord }) {
  if (wioaCase.appointments.length === 0) return null;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Appointments</CardTitle>
        <Link
          prefetch={false}
          href={`/learner/funding/appointments/${wioaCase.id}`}
          className="text-xs font-medium text-[var(--nfcap-accent)] hover:underline"
        >
          View all
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {wioaCase.appointments.map((a) => (
          <div key={a.id} className="rounded-lg border border-[var(--nfcap-border)] p-3">
            <p className="text-sm font-medium text-[var(--ink)]">
              {a.type === 'ORIENTATION'
                ? 'Orientation'
                : a.type === 'INTAKE'
                  ? 'Intake appointment'
                  : 'Follow-up'}
            </p>
            <p className="text-xs text-[var(--ink-muted)]">
              {new Date(a.scheduledAt).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </p>
            {a.notes && <p className="mt-1 text-sm text-[var(--ink-muted)]">{a.notes}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DocumentCard({
  doc,
  isExpanded,
  onExpand,
  onCollapse,
}: {
  doc: WioaDocumentRecord;
  isExpanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<WioaDocumentVersionRecord[] | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  async function viewVersion(versionId: string) {
    try {
      const url = await getWioaDocumentVersionUrlForLearner(versionId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the document.');
    }
  }

  async function viewCurrent() {
    try {
      const url = await getWioaDocumentUrlForLearner(doc.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the document.');
    }
  }

  async function toggleHistory() {
    if (history !== null) {
      setHistory(null);
      return;
    }
    setLoadingHistory(true);
    try {
      setHistory(await getWioaDocumentVersionsForLearner(doc.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load upload history.');
    } finally {
      setLoadingHistory(false);
    }
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await uploadWioaDocument(doc.id, file);
        if (!result.ok) {
          setError(result.error);
        } else {
          toast.success(`${doc.requirementName} uploaded`);
          onCollapse();
          router.refresh();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed. Please try again.';
        setError(message);
        toast.error(message);
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    });
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (pending) return;
    handleFile(e.dataTransfer.files?.[0]);
  }

  function handleDelete() {
    setError(null);
    startTransition(async () => {
      const result = await deleteWioaDocumentFile(doc.id);
      if (!result.ok) {
        setError(result.error);
        toast.error(result.error);
      } else {
        toast.success(`${doc.requirementName} removed`);
        router.refresh();
      }
    });
  }

  // Capped is checked server-side too (uploadWioaDocument returns the friendly cap error either
  // way) — hiding the button here is purely so a learner who's hit the limit sees the "message
  // your case manager" copy instead of a button that would just fail.
  //
  // UPLOADED/UNDER_REVIEW is included here, not just MISSING/REJECTED — before now, a learner who
  // noticed they'd attached the wrong file had no way to fix it themselves until staff rejected
  // it. `uploadWioaDocument` already archives whatever file this replaces as a version and resets
  // status to UPLOADED regardless of what it was, so this is a pure UI gate, not a new server
  // capability. ACCEPTED stays out on purpose — spec Section 9's resubmission flow is for a
  // rejection, not for a learner second-guessing a document staff already reviewed.
  const canUpload =
    (doc.status === 'MISSING' ||
      doc.status === 'REJECTED' ||
      doc.status === 'UPLOADED' ||
      doc.status === 'UNDER_REVIEW') &&
    !doc.isCapped;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--nfcap-border)] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-[var(--ink)]">{doc.requirementName}</p>
          <p className="text-xs text-[var(--ink-muted)]">{doc.requirementDescription}</p>
        </div>
        <Badge tone={docStatusTone[doc.status]}>{docStatusLabel[doc.status]}</Badge>
      </div>
      {doc.fileName && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--nfcap-border)] p-2.5">
          <button
            type="button"
            onClick={viewCurrent}
            title="Open this file"
            className="group flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-[var(--surface-muted)] text-[10px] font-bold text-[var(--ink-muted)]">
              {fileTypeBadge(doc.fileName)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--ink)] group-hover:text-[var(--nfcap-accent)] group-hover:underline">
                {doc.fileName}
              </p>
              <p className="text-xs" style={{ color: docStatusTextColor[doc.status] }}>
                {docStatusLabel[doc.status]}
                {doc.uploadedAt && ` · ${formatDate(doc.uploadedAt)}`}
              </p>
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-1.5">
            {doc.status === 'ACCEPTED' && (
              <Icon name="check" className="size-5 text-[var(--status-complete)]" />
            )}
            {canUpload && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={handleDelete}
                aria-label="Remove this file"
                title="Remove this file"
              >
                <Icon name="trash" className="size-4" />
              </Button>
            )}
          </div>
        </div>
      )}
      {doc.status === 'REJECTED' && doc.rejectionReason && (
        <p className="text-xs text-[var(--status-problem)]">{doc.rejectionReason}</p>
      )}
      {doc.isCapped && (
        <p className="text-xs text-[var(--status-problem)]">
          You&apos;ve reached the upload limit for this document — message your case manager and
          they&apos;ll help you upload a new file.
        </p>
      )}
      {error && <p className="text-xs text-[var(--status-problem)]">{error}</p>}
      {canUpload && !isExpanded && (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={onExpand}>
            <Icon name="upload" className="size-4" />
            {doc.status === 'REJECTED' || doc.status === 'UPLOADED' || doc.status === 'UNDER_REVIEW'
              ? 'Replace file'
              : 'Upload'}
          </Button>
        </div>
      )}
      {canUpload && isExpanded && (
        <div
          onClick={() => !pending && fileInputRef.current?.click()}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!pending) setIsDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed p-4 text-center transition-colors ${
            pending
              ? 'cursor-default border-[var(--nfcap-border)]'
              : isDragging
                ? 'cursor-pointer border-[var(--nfcap-accent)] bg-[var(--nfcap-accent)]/10'
                : 'cursor-pointer border-[var(--nfcap-border)] hover:border-[var(--nfcap-accent)]'
          }`}
        >
          {pending ? (
            <>
              <Spinner className="h-5 w-5" />
              <p className="text-xs text-[var(--ink-muted)]">Uploading…</p>
            </>
          ) : (
            <>
              <Icon name="upload" className="size-5 text-[var(--ink-muted)]" />
              <p className="text-xs text-[var(--ink-muted)]">
                Drag & drop {doc.status === 'MISSING' ? 'a file' : 'a replacement'} here, or
              </p>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline">
                  {doc.status === 'REJECTED' ||
                  doc.status === 'UPLOADED' ||
                  doc.status === 'UNDER_REVIEW'
                    ? 'Replace file'
                    : 'Browse file'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCollapse();
                  }}
                >
                  Cancel
                </Button>
              </div>
              <p className="text-[11px] text-[var(--ink-muted)]">PDF, JPG, or PNG</p>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </div>
      )}

      {doc.status !== 'MISSING' && doc.status !== 'NOT_APPLICABLE' && (
        <div>
          <button
            type="button"
            onClick={toggleHistory}
            className="text-xs text-[var(--ink-muted)] hover:underline"
          >
            {loadingHistory
              ? 'Loading history…'
              : history === null
                ? 'View upload history'
                : 'Hide upload history'}
          </button>
          {history !== null && (
            <ul className="mt-2 flex flex-col gap-1.5">
              {history.length === 0 && (
                <li className="text-xs text-[var(--ink-muted)]">No earlier uploads.</li>
              )}
              {history.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]"
                >
                  <button
                    type="button"
                    onClick={() => viewVersion(v.id)}
                    className="flex min-w-0 items-center gap-1.5 hover:underline"
                  >
                    <Icon name="paperclip" className="size-3.5 shrink-0" />
                    <span className="truncate">{v.fileName}</span>
                  </button>
                  <span className="shrink-0">
                    {v.uploadedAt.toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}{' '}
                    · {v.status === 'REJECTED' ? 'Rejected' : v.status.replace('_', ' ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
