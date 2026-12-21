'use client';

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { showActionError } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Badge, Button, Dialog, Field, Input, Textarea } from '@/components/ui';
import { DateTimeField } from '@/components/ui/DateTimeField';
import { Icon } from '@/components/icons';
import { RowActionsMenu } from '@/components/ui/DataTableCard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/admin-ui/dropdown-menu';
// All of this file's dropdowns are migrated off the bare-native @/components/ui Select (no
// styling beyond a CSS class — the browser's own oversized native listbox) onto the Radix-based
// component already used by the rest of the app (@/components/admin-ui, e.g. CohortsView.tsx).
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import {
  setWioaDocumentStatus,
  advanceWioaEligibilityStatus,
  getWioaDocumentUrl,
  getWioaDocumentVersions,
  getWioaDocumentVersionUrl,
  allowAnotherWioaDocumentUpload,
  assignWioaCasePartnerStaff,
  updateWioaFunding,
  markWioaEtplInterestDeclared,
  addAdHocWioaDocumentRequirement,
  rescheduleOrientationAppointment,
  type WioaFundingFields,
  type WioaDocumentVersionRecord,
} from '@/lib/actions/wioa';
import { advanceWioaFundingStatus } from '@/lib/actions/wioa';
import type { WioaCaseDetail, WioaDocumentRecord, WioaFundingRecord } from '@/lib/data/wioa';
import type { LearnerRecord } from '@/lib/data/learners';
import type {
  WioaEligibilityStatus,
  WioaFundingStatus,
  AppointmentType,
} from '@/generated/prisma/enums';
import {
  WIOA_STATUS_LABEL,
  WIOA_ELIGIBILITY_STATUS_STAFF_NEXT_STEP,
  WIOA_ELIGIBILITY_STATUS_OWNER,
  WIOA_UI_PHASES,
  WIOA_ELIGIBILITY_STATUS_ORDER,
  WIOA_ELIGIBILITY_STATUS_PHASE,
  nextStatusOptions,
  WIOA_FUNDING_STATUS_ORDER,
  WIOA_FUNDING_STATUS_LABEL,
  nextFundingStatusOptions,
  getEligibilityBlockReason,
  getFundingSequencingBlockReason,
  getFundingStatusBlockReason,
  ORIENTATION_OUTCOME_OPTIONS,
} from '@/lib/wioa/status';

type FundingRequest = NonNullable<WioaCaseDetail['fundingRequests']>[number];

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

const APPOINTMENT_TYPE_LABEL: Record<string, string> = {
  ORIENTATION: 'Orientation',
  INTAKE: 'Intake',
  FOLLOWUP: 'Follow-up',
};

const COMMUNICATION_LABEL: Record<'EMAIL' | 'CALL' | 'NOTE', string> = {
  EMAIL: 'Email',
  CALL: 'Call',
  NOTE: 'Note',
};

// Only these two next-statuses ever pair with scheduling an Appointment in the same action
// (docs/build/WIOA_BUILD_WORKFLOW.md "Open decisions" — Appointment is authoritative for the date,
// the case status is a derived label staff sets alongside creating it).
const APPOINTMENT_STATUS_TYPE: Partial<Record<WioaEligibilityStatus, AppointmentType>> = {
  ORIENTATION_SCHEDULED: 'ORIENTATION',
  INTAKE_APPOINTMENT_SCHEDULED: 'INTAKE',
};

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatMoney(value: number | null | undefined): string | null {
  if (value == null) return null;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** Splits a two-word-or-more funding status label across two lines for the narrow chevron steps
 * (CLAUDE.local.md #5 — the real WIOA_FUNDING_STATUS_LABEL names are too long for one line at
 * equal chevron widths; this wraps at the natural midpoint instead of inventing a short-label
 * map). */
function wrapLabel(label: string) {
  const words = label.split(' ');
  const mid = Math.ceil(words.length / 2);
  return (
    <>
      {words.slice(0, mid).join(' ')}
      <br />
      {words.slice(mid).join(' ')}
    </>
  );
}

export function WioaCaseDetailView({
  wioaCase,
  basePath = '/coordinator',
  partnerStaffRoster,
}: {
  wioaCase: WioaCaseDetail;
  /** '/coordinator' or '/partner' — "All Cases"/"My Cases" breadcrumb back-link target. */
  basePath?: '/coordinator' | '/partner';
  /** Only passed on the Coordinator dashboard — turns on the assignment control. Partner Staff
   * views their assignment read-only via wioaCase.assignedPartnerStaffName. */
  partnerStaffRoster?: LearnerRecord[];
}) {
  const [, startTransition] = useTransition();
  const isCoordinator = basePath === '/coordinator';
  const phase = useEligibilityPhase(wioaCase);
  // The phase tracker sticks to the top while the page scrolls; the right rail sticks just below
  // it, so the rail's offset has to follow the tracker's real height (it wraps on narrow widths).
  const rootRef = useRef<HTMLDivElement>(null);
  const trackerRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    const tracker = trackerRef.current;
    const rail = railRef.current;
    if (!root) return;
    const set = () => {
      const stickH = tracker?.offsetHeight ?? 0;
      // A rail taller than the window scrolls with the page until its own bottom edge reaches the
      // window's bottom, then pins there (negative top) while the left column keeps scrolling;
      // a short rail just pins under the tracker.
      const under = stickH + 12;
      const bottomPin = rail ? window.innerHeight - rail.offsetHeight - 32 : under;
      root.style.setProperty('--case-rail-top', `${Math.min(under, bottomPin)}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    if (tracker) ro.observe(tracker);
    if (rail) ro.observe(rail);
    window.addEventListener('resize', set);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', set);
    };
  }, [phase.isClosed]);

  return (
    <div ref={rootRef} className="flex flex-col gap-5">
      <CaseCrumb wioaCase={wioaCase} basePath={basePath} />

      {/* Page-level closed-case banner (coordinator only) — visible regardless of which tab is
          open, replacing the inline `.path-terminal` render that used to live only inside
          EligibilitySection. /partner keeps that inline render untouched. */}
      {isCoordinator && wioaCase.status === 'CLOSED_INELIGIBLE' && (
        <div className="case-banner">
          <span>
            ✕ {WIOA_STATUS_LABEL.CLOSED_INELIGIBLE} — this case has been closed and recorded as not
            WIOA eligible{wioaCase.closureReason ? `: ${wioaCase.closureReason}` : ''}.
          </span>
        </div>
      )}

      <CaseHeader
        wioaCase={wioaCase}
        recordHref={isCoordinator ? `${basePath}/${wioaCase.id}/record` : undefined}
      />

      {/* Full width, above the grid (2026-12-01) — matches the width this has always had.
          The step row is here too, not the card below it (see .bodygrid's comment): only the
          card/readback-note moved into the grid, which is what the step row's own height
          otherwise prevented. */}
      <div ref={trackerRef} className="case-tracker-sticky">
        <EligibilityTabsHeader isCoordinator={isCoordinator} phase={phase} />
        {!phase.isClosed && (
          <EligibilityStepRow
            wioaCase={wioaCase}
            phase={phase.selectedPhase}
            isCurrentPhase={phase.selectedPhase === phase.currentPhase}
          />
        )}
      </div>

      {/* One shared grid for the rest of the overview (2026-12-01 — previously the eligibility
          card and its rail were their own single-row grid above this one; when the rail (Case
          details + Activity) ran taller than the card, which it usually does, "Course funding"
          below had to wait for the taller rail before it could start, leaving a large dead gap
          under the shorter card. One grid lets the left column (eligibility card → funding
          cards) and right column (eligibility rail panels → the rest of the rail) each flow at
          their own height instead of being forced to match row-for-row — and since the tab
          strip + step row above are now outside this grid entirely, the grid's top edge is the
          "You are here" card's own top edge, which is what lines it up with the right rail's
          first panel instead of the rail starting well above the card. */}
      <div className="bodygrid">
        <div>
          {!phase.isClosed && (
            <EligibilityPhaseBody
              wioaCase={wioaCase}
              selectedPhase={phase.selectedPhase}
              isCurrentPhase={phase.selectedPhase === phase.currentPhase}
              isCoordinator={isCoordinator}
              onReturnToCurrent={() =>
                phase.currentPhaseIndex >= 0 &&
                phase.setSelectedPhase(phase.currentPhase as (typeof WIOA_UI_PHASES)[number])
              }
              canGoBack={phase.currentPhaseIndex > 0}
              onGoBack={() =>
                phase.currentPhaseIndex > 0 &&
                phase.setSelectedPhase(WIOA_UI_PHASES[phase.currentPhaseIndex - 1])
              }
            />
          )}

          <div id="course-funding" />
          {!wioaCase.fundingRequests || wioaCase.fundingRequests.length === 0 ? (
            <EmptyFundingCard wioaCase={wioaCase} />
          ) : (
            <>
              {/* The empty card carries its own title; the heading only helps once there are several. */}
              <div className="sect-h">
                Course funding — one per course, independently advanceable
              </div>
              {wioaCase.fundingRequests.map((fr) => (
                <FundingSection key={fr.id} courseCase={fr} />
              ))}
            </>
          )}

          {/* Documents is one rendering, always here, regardless of funding-request state
              (D-14, 2026-12-03) — it used to also live as a collapsed right-rail summary once a
              funding request existed, which opened a third, separate breadcrumbed view
              (`DocumentsView`) on click and left this column's funding card(s) sitting beside a
              lot of empty space. Document review is a real, always-usable action independent of
              eligibility/funding status, so one full list in one place is simpler than three
              different renderings of the same data. */}
          <DocumentsInlineCard wioaCase={wioaCase} startTransition={startTransition} />
          <ActivityCard
            wioaCase={wioaCase}
            activityHref={isCoordinator ? `${basePath}/${wioaCase.id}/activity` : undefined}
          />
        </div>

        <div ref={railRef} className="case-rail-sticky">
          <RightRail
            wioaCase={wioaCase}
            partnerStaffRoster={partnerStaffRoster}
            showEligibilityPanels={isCoordinator && !phase.isClosed}
          />
        </div>
      </div>
    </div>
  );
}

/** Same green/red/amber status pill in the case header and the "Case details" panel. */
function StatusBadge({ status }: { status: WioaCaseDetail['status'] }) {
  const tone =
    status === 'WIOA_ELIGIBLE' ? 'success' : status === 'CLOSED_INELIGIBLE' ? 'danger' : 'pending';
  return <Badge tone={tone}>{WIOA_STATUS_LABEL[status]}</Badge>;
}

function CaseCrumb({
  wioaCase,
  basePath,
}: {
  wioaCase: WioaCaseDetail;
  basePath: '/coordinator' | '/partner';
}) {
  return (
    <div className="crumbrow">
      <Link href={basePath} style={{ color: 'inherit', textDecoration: 'none' }}>
        {basePath === '/partner' ? 'My Cases' : 'All Cases'}
      </Link>
      <span className="sep">/</span>
      <span className="cur">{wioaCase.learnerName}</span>
    </div>
  );
}

/** The .rhdr header shared by the overview and documents views (CRD02/CRD03 redraw,
 * 2026-11-28) — replaces the old .phdr/.pring completion-ring shell for this screen. No course
 * title here (QC finding Q-1/S4 — courses belong to the funding section, not the case header). */
function CaseHeader({
  wioaCase,
  recordHref,
}: {
  wioaCase: WioaCaseDetail;
  /** Coordinator only — the record includes funding amounts, so Partner Staff never get it. */
  recordHref?: string;
}) {
  return (
    <div className="rhdr">
      <div className="rhdr-left">
        <div className="rhdr-avatar">{initials(wioaCase.learnerName)}</div>
        <div style={{ minWidth: 0 }}>
          <div className="rhdr-titlerow">
            <h1 className="rhdr-name">{wioaCase.learnerName}</h1>
            <StatusBadge status={wioaCase.status} />
          </div>
          <p className="rhdr-sub">WIOA Case{wioaCase.boardName && <> · {wioaCase.boardName}</>}</p>
          <div className="rhdr-meta">
            <span>
              <Icon name="mail" width={15} height={15} strokeWidth={2.4} /> {wioaCase.learnerEmail}
            </span>
            <span>
              <Icon name="calendar" width={15} height={15} strokeWidth={2.4} /> Opened{' '}
              {formatDate(wioaCase.createdAt)}
            </span>
            <span>Case ID: {wioaCase.id}</span>
          </div>
        </div>
      </div>
      {recordHref && (
        <Link href={recordHref} target="_blank" className="btn-secondary btn-sm rhdr-export">
          <Icon name="download" width={15} height={15} strokeWidth={2.4} /> Export case record
        </Link>
      )}
    </div>
  );
}

/** Click-through phase state shared by `EligibilityTabsHeader` (the label + tab strip, full page
 * width) and `EligibilityPhasePanel` (the step row + advance control, now inside `.bodygrid`'s
 * left column — 2026-12-01, split out of one `EligibilitySection` component so those two pieces
 * can render in different places in the page while still sharing one `selectedPhase`). */
function useEligibilityPhase(wioaCase: WioaCaseDetail) {
  const isClosed = wioaCase.status === 'CLOSED_INELIGIBLE';
  const currentPhase = WIOA_ELIGIBILITY_STATUS_PHASE[wioaCase.status];
  const currentPhaseIndex = WIOA_UI_PHASES.indexOf(currentPhase as (typeof WIOA_UI_PHASES)[number]);
  const [selectedPhase, setSelectedPhase] = useState<(typeof WIOA_UI_PHASES)[number]>(
    currentPhaseIndex >= 0 ? (currentPhase as (typeof WIOA_UI_PHASES)[number]) : WIOA_UI_PHASES[0],
  );
  // Snap back to wherever the case actually stands once its phase changes (e.g. right after
  // advancing across a phase boundary) — otherwise a stale readback selection from before the
  // advance would keep showing a past phase as if the user were still reviewing it on purpose.
  // Adjusting state during render (React's own pattern for this, not an effect) rather than
  // setState-in-an-effect, which would cascade an extra render.
  const [trackedPhase, setTrackedPhase] = useState(currentPhase);
  if (currentPhase !== trackedPhase) {
    setTrackedPhase(currentPhase);
    if (currentPhaseIndex >= 0) setSelectedPhase(currentPhase as (typeof WIOA_UI_PHASES)[number]);
  }
  return { isClosed, currentPhase, currentPhaseIndex, selectedPhase, setSelectedPhase };
}

/** Eligibility as a click-through tab strip across its 5 phases (DEMO-1 item 1) — a sibling of
 * each funding path below it (DEMO-2), using the existing WIOA_UI_PHASES/
 * WIOA_ELIGIBILITY_STATUS_PHASE map rather than a new one. Matches
 * temp_ss/mockups/WIOA-PIPELINE-I-unified-step-component.html: a done phase is clickable and opens
 * a read-only "readback" panel of its own step(s), the current phase's tab opens the live
 * step row + advance control (`EligibilityPhasePanel`, rendered separately — see that component's
 * own comment). A terminal case status replaces the whole strip rather than rendering as a step in
 * it (same rule as the funding paths, QC finding Q-2). Entirely driven by WIOA_UI_PHASES's length —
 * "Eligibility Process" split into it plus "Eligibility Review" (2026-11-30, its 8-step row was
 * overflowing its card on a real window width) without touching any of the logic here.
 *
 * Full page width, deliberately outside `.bodygrid` (2026-12-01) — `EligibilityPhasePanel` below
 * it is the one that's inside the grid's left column, so its "You are here" card starts level with
 * the right rail's first panel instead of the grid having to account for this header's height too. */
function EligibilityTabsHeader({
  isCoordinator,
  phase,
}: {
  isCoordinator: boolean;
  phase: ReturnType<typeof useEligibilityPhase>;
}) {
  const { isClosed, currentPhaseIndex, selectedPhase, setSelectedPhase } = phase;
  return (
    // min-w-0: this is a flex item of the page's outer flex-col container, and flex items default
    // to min-width:auto (content-based), not 0 — without this override, the step row's own
    // unbreakable-until-ellipsis label text forced this whole section wider than the page instead
    // of the labels actually truncating, which is what overflowed the card border in practice
    // (found 2026-11-30, screenshot). The inner .elig-step/.elig-step-label min-width:0 rules only
    // stop that overflow once this ancestor also stops insisting on its content's full width.
    <div className="min-w-0">
      <div className="sect-h">
        Eligibility — one per learner{!isClosed && ', click a completed phase to review it'}
      </div>
      {isClosed && isCoordinator ? null : isClosed ? ( // for the coordinator path — nothing further to render here. // The page-level `.case-banner` (WioaCaseDetailView's main return) already covers this
        <div className="path-terminal">
          <span>✕</span>
          <span>{WIOA_STATUS_LABEL.CLOSED_INELIGIBLE}</span>
        </div>
      ) : (
        <div className="elig-tabs">
          {WIOA_UI_PHASES.map((p, i) => {
            const reached = i <= currentPhaseIndex;
            return (
              <button
                key={p}
                type="button"
                disabled={!reached}
                className={[
                  'elig-tab',
                  i < currentPhaseIndex ? 'done' : i === currentPhaseIndex ? 'is-now' : '',
                  p === selectedPhase ? 'selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => reached && setSelectedPhase(p)}
              >
                <span className="elig-tab-label">{p}</span>
                {i === currentPhaseIndex && <span className="elig-cap">You are here</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The step row for one pane of the tab strip above — full page width, rendered right after
 * `EligibilityTabsHeader`'s tabs (2026-12-01 split: this used to open `EligibilityPhaseBody`'s
 * `.elig-panel` together as one component, both narrowed to the grid's left column; the right
 * rail's first panel then started level with the tabs instead of level with the card below this
 * row, since the row's own height pushed the card down further than the rail. Splitting the row
 * out to sit beside the tabs, full width, and leaving only the card/readback-note inside the grid
 * is what lines the card up with the rail). A past phase's steps all render done (read-only,
 * "doesn't move the case"), the current phase's steps split into done/now/not-reached. One shared
 * `.elig-step` component for every phase instead of a different shape per tab
 * (temp_ss/mockups/WIOA-PIPELINE-I-unified-step-component.html's whole point). */
function EligibilityStepRow({
  wioaCase,
  phase,
  isCurrentPhase,
}: {
  wioaCase: WioaCaseDetail;
  phase: (typeof WIOA_UI_PHASES)[number];
  isCurrentPhase: boolean;
}) {
  // WIOA_ELIGIBLE is terminal — it replaces the path rather than rendering as a step in it (same
  // rule as CLOSED_INELIGIBLE and the funding paths, QC finding Q-2), so it's never one of
  // "Eligibility Review"'s displayed steps (it's the last status WIOA_ELIGIBILITY_STATUS_PHASE
  // maps to that phase — see status.ts).
  const statuses = WIOA_ELIGIBILITY_STATUS_ORDER.filter(
    (s) => WIOA_ELIGIBILITY_STATUS_PHASE[s] === phase && s !== 'WIOA_ELIGIBLE',
  );
  const liveIndex = statuses.indexOf(wioaCase.status);
  const isEligible = wioaCase.status === 'WIOA_ELIGIBLE';
  // Past this phase entirely (a readback tab), or this phase's own work is done because the case
  // moved on to WIOA Eligible — either way every one of its steps renders done. Only
  // "Eligibility Review" (the phase WIOA_ELIGIBLE itself maps to) needs the isEligible check;
  // every earlier phase is already necessarily complete once the case reaches WIOA_ELIGIBLE.
  const phaseComplete = !isCurrentPhase || (phase === 'Eligibility Review' && isEligible);

  const stepItems = statuses.map((s, i) => {
    const history = wioaCase.statusHistory.find((h) => h.status === s);
    const done = phaseComplete || i < liveIndex;
    const now = !phaseComplete && i === liveIndex;
    const sub = history ? formatDate(history.changedAt) : now ? 'In progress' : 'Not reached';
    return { s, i, done, now, sub };
  });

  return (
    // min-w-0: this row is now a direct child of the page's outer flex-col container (split out
    // of EligibilityTabsHeader's own min-w-0 wrapper 2026-12-01 — see this component's own
    // comment), so it needs that same override itself, or its labels stop truncating and force
    // the page wider again (the 2026-11-30 bug this guards against).
    // Coordinator and Partner Staff share the same flat-underline step row (reverted from a
    // coordinator-only connected-circle treatment after review found it added a visual layer
    // without adding information the flat row didn't already carry).
    <div className="elig-steprow min-w-0">
      {stepItems.map(({ s, i, done, now, sub }) => (
        <div
          key={s}
          className={`elig-step${done ? ' done' : ''}${now ? ' now' : ''}`}
          // .elig-step's 170px max-width keeps a 1-2-item phase (Registration/Matching/Contact)
          // from stretching one step absurdly wide across the whole row. That same cap left a
          // big dead gap on the right of a 3-4-item phase (Eligibility Process/Review) once this
          // row became full page width (2026-12-01) instead of a narrower grid column — lifted
          // here, per row, only once there are enough items for flex:1 to fill the width itself
          // rather than hit the cap.
          style={stepItems.length >= 3 ? { maxWidth: 'none' } : undefined}
        >
          <div className="elig-step-circle">{done ? '✓' : i + 1}</div>
          <div className="elig-step-text">
            <div className="elig-step-label">{WIOA_STATUS_LABEL[s]}</div>
            <div className="elig-step-sub">{sub}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The card/readback-note under `EligibilityStepRow` — inside `.bodygrid`'s left column (see that
 * grid's own comment), unlike the step row above it, which stays full width. */
function EligibilityPhaseBody({
  wioaCase,
  selectedPhase,
  isCurrentPhase,
  isCoordinator,
  onReturnToCurrent,
  canGoBack,
  onGoBack,
}: {
  wioaCase: WioaCaseDetail;
  selectedPhase: (typeof WIOA_UI_PHASES)[number];
  isCurrentPhase: boolean;
  isCoordinator: boolean;
  onReturnToCurrent: () => void;
  canGoBack?: boolean;
  onGoBack?: () => void;
}) {
  const isEligible = wioaCase.status === 'WIOA_ELIGIBLE';
  const eligibleEntry = [...wioaCase.statusHistory]
    .reverse()
    .find((h) => h.status === 'WIOA_ELIGIBLE');

  return (
    <div className="elig-panel">
      {isCurrentPhase ? (
        isEligible ? (
          <div className="elig-done">
            <span className="elig-done-ico">
              <Icon name="check" width={18} height={18} strokeWidth={3} />
            </span>
            <div>
              <div className="elig-done-t">Eligibility complete</div>
              {eligibleEntry && (
                <div className="elig-done-s">
                  Approved {formatDate(eligibleEntry.changedAt)} by {eligibleEntry.changedByName}
                </div>
              )}
            </div>
            <a href="#course-funding" className="btn-secondary btn-sm elig-done-btn">
              Go to course funding ↓
            </a>
          </div>
        ) : (
          // Case details + Activity (previously a side-by-side rail here) now live at the top of
          // the page's one shared right rail (`RightRail`'s `showEligibilityPanels`) instead —
          // see the 2026-12-01 comment on the overview's `.bodygrid` above.
          <CurrentStatusCard
            wioaCase={wioaCase}
            isCoordinator={isCoordinator}
            canGoBack={canGoBack}
            onGoBack={onGoBack}
          />
        )
      ) : (
        <PastPhaseReadback
          wioaCase={wioaCase}
          phase={selectedPhase}
          onReturnToCurrent={onReturnToCurrent}
        />
      )}
    </div>
  );
}

/** 2026-12-04 fix: clicking "Back" used to collapse this whole card down to one generic sentence
 * with no actual content from the phase being reviewed — the step row above still showed dates,
 * but nothing here showed *what was recorded*. Shows whatever fields were actually captured for
 * the selected past phase (straight off `wioaCase`, same read-only data the live card writes),
 * instead of just a placeholder. A phase with nothing recorded (Registration/Matching/Contact
 * today) still falls back to the note alone — the step row above already carries their only
 * content (reached/not-reached + date). */
function PastPhaseReadback({
  wioaCase,
  phase,
  onReturnToCurrent,
}: {
  wioaCase: WioaCaseDetail;
  phase: (typeof WIOA_UI_PHASES)[number];
  onReturnToCurrent: () => void;
}) {
  const rows: { label: string; value: string }[] = [];
  if (phase === 'Eligibility Process') {
    if (wioaCase.orientationOutcome) {
      rows.push({ label: 'Orientation outcome', value: wioaCase.orientationOutcome });
    }
    if (wioaCase.calJobsAccountId) {
      rows.push({ label: 'CalJOBS account ID', value: wioaCase.calJobsAccountId });
    }
  }
  if (phase === 'Eligibility Review') {
    if (wioaCase.eligibilityDeterminationNotes) {
      rows.push({
        label: 'Eligibility determination notes',
        value: wioaCase.eligibilityDeterminationNotes,
      });
    }
    if (wioaCase.closureReason) {
      rows.push({ label: 'Closure reason', value: wioaCase.closureReason });
    }
  }

  return (
    <>
      <p className="elig-readback-note">
        Reviewing a past phase — this doesn&apos;t move the case.{' '}
        <button type="button" className="elig-link" onClick={onReturnToCurrent}>
          Return to where it actually stands →
        </button>
      </p>
      {rows.length > 0 && (
        <div className="flex flex-col gap-2" style={{ marginTop: 10 }}>
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between text-sm gap-3">
              <span className="text-[var(--ink-muted)]">{r.label}</span>
              <span className="text-[var(--ink)] font-medium">{r.value}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Activity log (status moves + ETPL interest). Lives in the page's left column, under Documents,
 * so it balances the taller right rail. Coordinator gets the latest few plus a link to the full
 * page; Partner Staff has no such page, so it shows everything. */
function ActivityCard({
  wioaCase,
  activityHref,
}: {
  wioaCase: WioaCaseDetail;
  activityHref?: string;
}) {
  // Appended rather than interleaved by real timestamp — this list's job is "what moved
  // recently," not a perfectly merged timeline across every field this case tracks.
  const activity = [...wioaCase.statusHistory].reverse().map((h) => ({
    message: `Moved to ${WIOA_STATUS_LABEL[h.status]}`,
    by: h.changedByName,
    at: formatDate(h.changedAt),
  }));
  if (wioaCase.etplInterestDeclaredAt) {
    activity.push({
      message: 'ETPL interest declared',
      by: '—',
      at: formatDate(wioaCase.etplInterestDeclaredAt),
    });
  }
  const shown = activityHref ? activity.slice(0, 5) : activity;

  return (
    <div className="ccard">
      <div className="ccard-h">
        <div className="ccard-title">
          Activity <span className="cnt">{activity.length}</span>
        </div>
        {activityHref && activity.length > 5 && (
          <Link href={activityHref} style={{ fontWeight: 600, fontSize: 13, color: 'var(--ink)' }}>
            See all activity →
          </Link>
        )}
      </div>
      <div className="ccard-body" style={{ fontSize: 13.5 }}>
        {shown.length === 0
          ? 'No activity yet.'
          : shown.map((a, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 0',
                  borderTop: i === 0 ? 'none' : '1px solid var(--nfcap-border)',
                }}
              >
                <span style={{ color: 'var(--ink)' }}>{a.message}</span>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                  by {a.by} · {a.at}
                </span>
              </div>
            ))}
      </div>
    </div>
  );
}

function RightRail({
  wioaCase,
  partnerStaffRoster,
  showEligibilityPanels,
}: {
  wioaCase: WioaCaseDetail;
  partnerStaffRoster?: LearnerRecord[];
  /** Prepends the "Case details" panel that used to live in its own rail beside the eligibility
   * card (2026-12-01 — merged here so the page has one continuous right column instead of two
   * stacked grids that each forced their row to match their taller side, leaving a dead gap under
   * the shorter one; see the overview's `.bodygrid` comment). Coordinator only (same scope the
   * old `EligibilityRightRail` had), and not once the case is closed — the page-level
   * `.case-banner` covers that state instead. */
  showEligibilityPanels?: boolean;
}) {
  const nextAppointment = wioaCase.appointments.find(
    (a) => !a.completedAt && new Date(a.scheduledAt) >= new Date(),
  );

  return (
    <div>
      {showEligibilityPanels && (
        <div className="rpanel">
          <div className="rpanel-h">
            <span className="left">Case details</span>
          </div>
          <div className="rpanel-b">
            <div className="rpanel-row">
              <span className="k">Learner</span>
              <span className="v">{wioaCase.learnerName}</span>
            </div>
            <div className="rpanel-row">
              <span className="k">Email</span>
              <span className="v">{wioaCase.learnerEmail}</span>
            </div>
            <div className="rpanel-row">
              <span className="k">Board</span>
              <span className="v">{wioaCase.boardName ?? '—'}</span>
            </div>
            <div className="rpanel-row">
              <span className="k">Stage</span>
              <span className="v">
                <StatusBadge status={wioaCase.status} />
              </span>
            </div>
            <div className="rpanel-row">
              <span className="k">ETPL interest</span>
              <span className="v">
                {wioaCase.etplInterestDeclaredAt
                  ? `Declared ${formatDate(wioaCase.etplInterestDeclaredAt)}`
                  : 'Not recorded'}
              </span>
            </div>
            <div className="rpanel-row">
              <span className="k">Orientation outcome</span>
              <span className="v">{wioaCase.orientationOutcome ?? 'Not recorded'}</span>
            </div>
            <div className="rpanel-row">
              <span className="k">CalJOBS account ID</span>
              <span className="v">{wioaCase.calJobsAccountId ?? '—'}</span>
            </div>
          </div>
        </div>
      )}

      {partnerStaffRoster ? (
        <div className="rpanel">
          <div className="rpanel-h">
            <span className="left">
              <Icon name="users" className="size-4" />
              Assigned Partner Staff
            </span>
          </div>
          <div className="rpanel-b">
            <AssignmentControl wioaCase={wioaCase} partnerStaffRoster={partnerStaffRoster} />
          </div>
        </div>
      ) : (
        <div className="rpanel">
          <div className="rpanel-h">
            <span className="left">Assigned Partner Staff</span>
          </div>
          <div className="rpanel-b">
            {wioaCase.assignedPartnerStaffName
              ? `Assigned to ${wioaCase.assignedPartnerStaffName}`
              : 'Not yet assigned.'}
          </div>
        </div>
      )}

      <div className="rpanel">
        <div className="rpanel-h">
          <span className="left">
            Appointments <span className="cnt">{wioaCase.appointments.length}</span>
          </span>
        </div>
        <div className="rpanel-b">
          {nextAppointment
            ? `${formatDate(nextAppointment.scheduledAt)} · ${APPOINTMENT_TYPE_LABEL[nextAppointment.type] ?? nextAppointment.type}`
            : 'No upcoming appointment scheduled.'}
        </div>
      </div>

      <div className="rpanel">
        <div className="rpanel-h">
          <span className="left">Board contact</span>
        </div>
        <div className="rpanel-b">
          {wioaCase.contactName ? (
            <>
              {wioaCase.boardName ?? 'Primary contact'}
              <br />
              {wioaCase.contactName}
            </>
          ) : (
            'No contact matched.'
          )}
        </div>
      </div>

      <div className="rpanel">
        <div className="rpanel-h">
          <span className="left">
            Communications <span className="cnt">{wioaCase.communications.length}</span>
          </span>
        </div>
        <div className="rpanel-b">
          {wioaCase.communications.length === 0
            ? 'No outreach logged yet.'
            : `Last: ${COMMUNICATION_LABEL[wioaCase.communications[0].channel]}, ${formatDate(wioaCase.communications[0].sentAt)}.`}
        </div>
      </div>
    </div>
  );
}

/** Q9e (docs/plans/wioa-spec-alignment-kickoff.md #9) — lets staff add a one-off document ask to
 * this case only, separate from the board's standard checklist above. */
function AddAdHocDocumentRequirement({
  wioaCase,
  startTransition,
  open,
  setOpen,
}: {
  wioaCase: WioaCaseDetail;
  startTransition: ReturnType<typeof useTransition>[1];
  /** Lifted to DocumentsInlineCard so the "Add requirement" button can sit in the card header. */
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  function close() {
    setOpen(false);
    setError('');
  }

  function save() {
    setError('');
    startTransition(async () => {
      const result = await addAdHocWioaDocumentRequirement(wioaCase.id, name, description);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('Document requirement added');
      setName('');
      setDescription('');
      close();
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Add a document requirement"
      description="Asks the learner for one extra document on this case only."
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!name.trim()}>
            Add
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Requirement name" htmlFor="adhoc-name" error={error}>
          <Input
            id="adhoc-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Proof of enrollment letter"
          />
        </Field>
        <Field label="Description" htmlFor="adhoc-description">
          <Textarea
            id="adhoc-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What the case manager asked for, and why."
          />
        </Field>
      </div>
    </Dialog>
  );
}

function DocumentReviewRow({
  doc,
  startTransition,
}: {
  doc: WioaDocumentRecord;
  startTransition: ReturnType<typeof useTransition>[1];
}) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [history, setHistory] = useState<WioaDocumentVersionRecord[] | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  async function viewFile() {
    try {
      const url = await getWioaDocumentUrl(doc.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the document.');
    }
  }

  async function viewVersion(versionId: string) {
    try {
      const url = await getWioaDocumentVersionUrl(versionId);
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
      const versions = await getWioaDocumentVersions(doc.id);
      // Nothing to list — a toast instead of an empty full-width row.
      if (versions.length === 0) toast('No earlier versions.');
      else setHistory(versions);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load document history.');
    } finally {
      setLoadingHistory(false);
    }
  }

  function review(status: 'ACCEPTED' | 'REJECTED') {
    startTransition(async () => {
      const result = await setWioaDocumentStatus(
        doc.id,
        status,
        status === 'REJECTED' ? reason : undefined,
      );
      if (result.ok) {
        toast.success(status === 'ACCEPTED' ? 'Document accepted' : 'Document rejected');
        setReviewing(false);
        setReason('');
        router.refresh();
      } else {
        showActionError(result.error);
      }
    });
  }

  function allowAnotherUpload() {
    startTransition(async () => {
      try {
        const result = await allowAnotherWioaDocumentUpload(doc.id);
        if (!result.ok) {
          showActionError(result.error);
          return;
        }
        toast.success('The learner can upload this document again.');
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not update the upload limit.');
      }
    });
  }

  const needsReview = doc.status === 'UPLOADED' || doc.status === 'UNDER_REVIEW';
  const hasHistory = doc.status !== 'MISSING' && doc.status !== 'NOT_APPLICABLE';
  // No file, no history and no cap yet (a MISSING doc) means every menu item is hidden — don't show an empty menu.
  const hasMenu = !!doc.fileName || hasHistory || doc.isCapped;
  const showExtra = reviewing || doc.isCapped || history !== null;

  return (
    <>
      <tr>
        <td>
          <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
            <Icon name="file-text" className="size-4 shrink-0 text-[var(--ink-muted)]" />
            {doc.requirementName}
          </span>
        </td>
        <td>
          {doc.fileName ? (
            <button type="button" onClick={viewFile} title={doc.fileName} className="doc-file">
              <Icon name="paperclip" className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{doc.fileName}</span>
            </button>
          ) : (
            <span className="text-[var(--ink-faint)]">—</span>
          )}
        </td>
        <td>
          <Badge tone={docStatusTone[doc.status]}>{doc.status.replace('_', ' ')}</Badge>
        </td>
        <td className="text-[var(--ink-muted)]">
          {doc.uploadedAt ? formatDate(doc.uploadedAt) : '—'}
        </td>
        <td>
          <div className="flex items-center justify-end gap-2">
            {needsReview && !reviewing && (
              <>
                <Button size="sm" onClick={() => review('ACCEPTED')}>
                  <Icon name="check" className="size-4" />
                  Accept
                </Button>
                <Button size="sm" variant="outline" onClick={() => setReviewing(true)}>
                  <Icon name="x" className="size-4" />
                  Reject
                </Button>
              </>
            )}
            {doc.status === 'MISSING' && (
              <span className="text-xs text-[var(--ink-muted)]">Waiting for learner</span>
            )}
            {hasMenu && (
              <RowActionsMenu label={`Actions for ${doc.requirementName}`}>
                {doc.fileName && (
                  <DropdownMenuItem onSelect={viewFile}>
                    <Icon name="paperclip" className="h-4 w-4" />
                    View file
                  </DropdownMenuItem>
                )}
                {hasHistory && (
                  <DropdownMenuItem onSelect={toggleHistory}>
                    <Icon name="clock" className="h-4 w-4" />
                    {history === null ? 'View past versions' : 'Hide past versions'}
                  </DropdownMenuItem>
                )}
                {doc.isCapped && (
                  <DropdownMenuItem onSelect={allowAnotherUpload}>
                    <Icon name="upload" className="h-4 w-4" />
                    Allow another upload
                  </DropdownMenuItem>
                )}
              </RowActionsMenu>
            )}
          </div>
        </td>
      </tr>
      {showExtra && (
        <tr className="doc-extra">
          <td colSpan={5}>
            <div className="flex flex-col gap-2">
              {reviewing && (
                <div className="flex flex-col gap-2">
                  <Field label="Rejection reason" htmlFor={`reason-${doc.id}`}>
                    <Textarea
                      id={`reason-${doc.id}`}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      rows={2}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => review('REJECTED')}>
                      Confirm reject
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setReviewing(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {doc.isCapped && (
                <div className="flex flex-col gap-2 rounded-md border border-[var(--status-problem)] bg-[var(--status-problem-bg)] p-2">
                  <p className="text-xs text-[var(--status-problem)]">
                    Upload limit reached — the learner can no longer resubmit this document on their
                    own.
                  </p>
                  <Button size="sm" variant="outline" onClick={allowAnotherUpload}>
                    Allow another upload
                  </Button>
                </div>
              )}

              {history !== null && (
                <div className="rounded-lg border-2 border-[var(--nfcap-border-strong,#cbd5e1)] bg-[var(--surface)] p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold text-[var(--ink)]">
                      Past versions{' '}
                      <span className="text-[var(--ink-muted)]">({history.length})</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setHistory(null)}
                      aria-label="Close past versions"
                      className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                    >
                      <Icon name="x" className="size-4" />
                    </button>
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {history.length === 0 && (
                      <li className="text-xs text-[var(--ink-muted)]">No earlier versions.</li>
                    )}
                    {history.map((v) => (
                      <li
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--nfcap-border)] bg-[var(--surface-muted)] p-2"
                      >
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            onClick={() => viewVersion(v.id)}
                            className="flex items-center gap-1.5 text-xs text-[var(--nfcap-accent)] hover:underline"
                          >
                            <Icon name="paperclip" className="size-3.5" />
                            {v.fileName}
                          </button>
                          <span className="text-[11px] text-[var(--ink-muted)]">
                            Uploaded{' '}
                            {v.uploadedAt.toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </span>
                          {v.status === 'REJECTED' && v.rejectionReason && (
                            <span className="text-[11px] text-[var(--status-problem)]">
                              {v.rejectionReason}
                            </span>
                          )}
                        </div>
                        <Badge tone={docStatusTone[v.status]}>{v.status.replace('_', ' ')}</Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function AssignmentControl({
  wioaCase,
  partnerStaffRoster,
}: {
  wioaCase: WioaCaseDetail;
  partnerStaffRoster: LearnerRecord[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function assign(partnerStaffId: string) {
    startTransition(async () => {
      const result = await assignWioaCasePartnerStaff(
        wioaCase.id,
        partnerStaffId === 'unassigned' ? null : partnerStaffId,
      );
      if (result.ok) {
        toast.success(partnerStaffId === 'unassigned' ? 'Case unassigned' : 'Case assigned');
        router.refresh();
      } else {
        showActionError(result.error);
      }
    });
  }

  const assigned = wioaCase.assignedPartnerStaffName;

  return (
    <div className="flex items-center gap-3">
      <span className="assign-av" aria-hidden="true">
        {assigned ? initials(assigned) : <Icon name="user" className="size-4" />}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">
        {assigned ?? 'Unassigned'}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" disabled={pending}>
            {assigned ? 'Change' : 'Assign Staff'}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {partnerStaffRoster.map((p) => (
            <DropdownMenuItem key={p.id} onSelect={() => assign(p.id)}>
              {p.name}
            </DropdownMenuItem>
          ))}
          {assigned && (
            <DropdownMenuItem onSelect={() => assign('unassigned')}>Unassign</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** yyyy-MM-ddThh:mm for <input type="datetime-local">, or '' when unset. */
function toDatetimeLocal(value: Date | string | null | undefined): string {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 16);
}

/** yyyy-MM-dd for <input type="date">, or '' when unset. */
function toDateInput(value: Date | string | null | undefined): string {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 10);
}

/** Enter-to-submit for a bare field (no `<form>` wrapping these cards, so Enter is otherwise a
 * no-op — found 2026-11-29 after the GatedField edit-pencil fix: a coordinator who fixes a field
 * inline expects Enter to save it, same as any normal form). Shared by the per-row editors on
 * `FundingDetailsSection`, which each save only their own field, rather than re-implemented per
 * field. `FundingPipelineCard` deliberately does NOT wire this to its own `advance` — `advance`
 * saves every field in the card at once and transitions the funding stage, so firing it from
 * Enter on a single partially-typed field (e.g. "Requested amount") saved and advanced with no
 * confirmation step (`docs/build/DEFECTS_AND_HARDENING.md` D-13). That card's explicit "Save &
 * advance" button is the only way to trigger it. */
function handleEnterToSubmit(
  // HTMLButtonElement included for Radix's SelectTrigger, which renders a <button> under the
  // hood now that this file's dropdowns are off the native <select>.
  e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement>,
  submit: () => void,
  disabled: boolean,
) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (!disabled) submit();
}

/** The complete, current `WioaFundingFields` snapshot for a course case — every caller that saves
 * through `updateWioaFunding` (which always upserts every field, never a partial patch) needs this
 * same pass-through shape for whichever fields it isn't itself editing, so it doesn't silently
 * wipe them. One function instead of the same 12-field object rebuilt per caller
 * (`FundingPipelineCard` and the per-row editors on `FundingDetailsSection` below both share it). */
/** `fundingReviewStatus` and `authorizationStatus` are both free-text in the schema
 * (`EtplFundingRequest.fundingReviewStatus`/`FundingAuthorization.status`, `String?`, no DB enum)
 * — kept that way so a future real status set doesn't need a migration — but the UI only ever
 * offered these three as a typed hint ("e.g. Pending, Approved, Denied"). Found 2026-11-30: a
 * free-text input for a fixed set of options invites typos/inconsistent casing with no upside, so
 * every place either field is edited uses this as a dropdown instead. Shared between the two
 * fields since they're the same conceptual options today — split it the moment they diverge. */
const APPROVAL_STATUS_OPTIONS = ['Pending', 'Approved', 'Denied'] as const;

/** A pre-existing value typed before this was a dropdown (e.g. "In review") must still render as
 * its own selectable option — otherwise switching to a fixed list would silently blank out
 * whatever a save-without-changing-it then overwrites it with. */
function approvalStatusSelectOptions(current: string): readonly string[] {
  if (!current || (APPROVAL_STATUS_OPTIONS as readonly string[]).includes(current)) {
    return APPROVAL_STATUS_OPTIONS;
  }
  return [current, ...APPROVAL_STATUS_OPTIONS];
}

function buildFullFundingFields(funding: WioaFundingRecord | null | undefined): WioaFundingFields {
  const auth = funding?.authorization;
  return {
    trainingProgram: funding?.trainingProgram ?? undefined,
    etplProviderConfirmed: funding?.etplProviderConfirmed ?? false,
    submittedAt: toDatetimeLocal(funding?.submittedAt) || undefined,
    caseManagerNotifiedAt: toDatetimeLocal(funding?.caseManagerNotifiedAt) || undefined,
    requestedAmount: funding?.requestedAmount ?? undefined,
    fundingReviewStatus: funding?.fundingReviewStatus ?? undefined,
    requestStatus: funding?.status ?? undefined,
    itaIssuedAt: toDatetimeLocal(auth?.itaIssuedAt) || undefined,
    approvedAmount: auth?.approvedAmount ?? undefined,
    approvalDate: toDateInput(auth?.approvalDate) || undefined,
    trainingStartDate: toDateInput(auth?.trainingStartDate) || undefined,
    authorizationStatus: auth?.status ?? undefined,
  };
}

/** Ghost/locked preview of the funding path shown while `wioaCase.fundingRequests` is empty —
 * reuses FundingSection's own .ccard/.pathwrap/.path.sm/.path-step markup instead of a bare
 * sentence, so there's no visual jump once a real request exists (replaces
 * temp_ss/mockups/crd-course-funding-empty-state-options.html's Option 5). Document review is
 * deliberately NOT inside this card — it's a live, always-actionable task regardless of case
 * status, unlike the funding path itself, so it gets its own non-dashed DocumentsInlineCard
 * directly below rather than reading as locked/inactive too. */
function EmptyFundingCard({ wioaCase }: { wioaCase: WioaCaseDetail }) {
  const linearStatuses: WioaFundingStatus[] = WIOA_FUNDING_STATUS_ORDER.filter(
    (s) => s !== 'FUNDING_DECLINED',
  );
  const isEligible = wioaCase.status === 'WIOA_ELIGIBLE';

  return (
    <div className="ccard">
      <div className="ccard-h">
        <div className="ccard-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon name="book" width={18} height={18} strokeWidth={2.2} />
          Course Funding
          <span className="ccase-tag">Not started</span>
          <span style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--ink-muted)' }}>
            · one per course
          </span>
        </div>
      </div>
      <div className="ccard-body">
        <div className="fund-empty">
          <Icon name="book" width={44} height={44} strokeWidth={1.2} />
          <div>
            <div className="fund-empty-t">No course selected yet</div>
            <div className="fund-empty-s">
              Course funding information will appear here once the learner selects a training
              course.
              <br />
              {isEligible
                ? 'Funding cannot be requested until a course is selected.'
                : 'This case must reach WIOA Eligible before funding can be requested.'}
            </div>
          </div>
        </div>
        <div className="pathwrap" style={{ marginTop: 16 }}>
          <div className="path sm">
            {linearStatuses.map((s) => (
              <div key={s} className="path-step wrap2">
                {wrapLabel(WIOA_FUNDING_STATUS_LABEL[s])}
              </div>
            ))}
          </div>
        </div>
        <div className="fund-empty-foot">
          <span>{linearStatuses.length} funding milestones</span>
          <span>0 of {linearStatuses.length} completed</span>
        </div>
      </div>
    </div>
  );
}

/** Document review is a real, always-usable action independent of the case's eligibility/funding
 * status, so it renders unconditionally below the funding card(s) as an ordinary (non-dashed)
 * .rpanel-style card — not inside the locked ghost card, and not gated on a funding request
 * existing (temp_ss/mockups/crd-course-funding-empty-state-options.html, Option A).
 *
 * Found 2026-11-30: this used to be a read-only list with no way into the full `DocumentsView`,
 * so `AddAdHocDocumentRequirement` (Q9e) was unreachable for any case still before its first
 * funding request — which is most of a case's life, since that's everything through Eligibility
 * Process. Found again 2026-12-01: routing to the separate `DocumentsView` just to reach that one
 * control duplicated this same list on a second screen for no reason — `AddAdHocDocumentRequirement`
 * now renders directly below the list here instead. Found again 2026-12-03 (D-14,
 * docs/build/DEFECTS_AND_HARDENING.md): once a funding request existed, this card stopped
 * rendering altogether in favor of a collapsed right-rail summary that opened `DocumentsView` on
 * click — three different renderings of the same data, and the funding card(s) left sitting
 * beside a lot of empty space in the meantime. This card is now the only Documents rendering, in
 * every state; `DocumentsView` and the right rail's collapsed panel are gone. This card no longer
 * bails out at zero documents either, since staff need to be able to add the first ad-hoc
 * requirement too, not just review ones the board's standard checklist already created. */
function DocumentsInlineCard({
  wioaCase,
  startTransition,
}: {
  wioaCase: WioaCaseDetail;
  startTransition: ReturnType<typeof useTransition>[1];
}) {
  const [addOpen, setAddOpen] = useState(false);
  const docsAccepted = wioaCase.documents.filter((d) => d.status === 'ACCEPTED').length;
  const docsAwaiting = wioaCase.documents.filter(
    (d) => d.status === 'UPLOADED' || d.status === 'UNDER_REVIEW',
  ).length;

  return (
    <div id="funding-documents" className="rpanel" style={{ marginBottom: 32 }}>
      <div className="rpanel-h">
        <span className="left">
          Documents{' '}
          {wioaCase.documents.length > 0 && (
            <Badge tone={docsAccepted === wioaCase.documents.length ? 'success' : 'pending'}>
              {docsAccepted === wioaCase.documents.length
                ? 'All accepted'
                : `${docsAccepted} of ${wioaCase.documents.length} accepted${docsAwaiting > 0 ? ` · ${docsAwaiting} awaiting review` : ''}`}
            </Badge>
          )}
        </span>
        <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>
          <Icon name="plus" className="size-4" />
          Add requirement
        </Button>
      </div>
      <div className="rpanel-b">
        {wioaCase.documents.length === 0 ? (
          'No documents required for this case.'
        ) : (
          <table className="doc-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>File</th>
                <th>Status</th>
                <th>Uploaded</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {wioaCase.documents.map((doc) => (
                <DocumentReviewRow key={doc.id} doc={doc} startTransition={startTransition} />
              ))}
            </tbody>
          </table>
        )}
        <AddAdHocDocumentRequirement
          wioaCase={wioaCase}
          startTransition={startTransition}
          open={addOpen}
          setOpen={setAddOpen}
        />
      </div>
    </div>
  );
}

/** One course's funding pipeline: the step path (DEMO-1 item 2 — a sibling of the eligibility
 * path), the step-advance control (DEMO-3/A2) docked right below it (DEMO-1 item 3), and the
 * ETPL/funding milestone fields (DEMO-3/A4) presented as attribute rows under the step they
 * belong to. One instance per entry in `wioaCase.fundingRequests` (DEMO-3/A3) — no more pinning
 * to the first course case. */
/** Found 2026-11-30: with more than one course case on a master case, every card rendered fully
 * expanded at once — fine for one, unreadable for several. Closed cases (nothing left to act on)
 * default collapsed to a single row; an open/active case always defaults expanded, since that's
 * the one thing on this page actually needing attention. Either can still be toggled by hand. */
function FundingSection({ courseCase }: { courseCase: FundingRequest }) {
  // FUNDING_DECLINED is a terminal branch, not the furthest step in the linear order — it must
  // replace the path, never render as "Step 5 of 5" (QC finding Q-2).
  const isDeclined = courseCase.status === 'FUNDING_DECLINED';
  const isClosed = isDeclined || courseCase.status === 'APPRENTICESHIP_ENROLLMENT_COMPLETE';
  const [expanded, setExpanded] = useState(!isClosed);
  const linearStatuses: WioaFundingStatus[] = WIOA_FUNDING_STATUS_ORDER.filter(
    (s) => s !== 'FUNDING_DECLINED',
  );
  const linearIndex = linearStatuses.indexOf(courseCase.status);
  const requestedAmount = formatMoney(courseCase.funding?.requestedAmount);

  return (
    <div className="ccard">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="ccard-h w-full text-left"
        style={{ cursor: 'pointer' }}
        aria-expanded={expanded}
      >
        <div>
          <div className="ccard-title">{courseCase.courseTitle}</div>
          <div className="ccard-meta">
            Requested {formatDate(courseCase.createdAt)}
            {requestedAmount ? ` · ${requestedAmount} requested` : ' · amount not yet set'}
          </div>
        </div>
        <span className="flex items-center gap-2">
          {/* Open = green, Closed = neutral grey (not red) — "Closed" covers both a successful
              Apprenticeship Enrollment Complete and a declined request, so red would wrongly read
              as a problem on the successful case. Reuses the existing FND07 badge classes
              (design-system.css) rather than inventing new colors (2026-11-30). */}
          <span className={isClosed ? 'badge-neutral' : 'badge-complete'}>
            {isClosed ? 'Closed' : 'Open'}
          </span>
          <Icon
            name={expanded ? 'chevron-up' : 'chevron-down'}
            className="size-4 text-[var(--ink-muted)]"
          />
        </span>
      </button>
      {expanded && (
        <div className="ccard-body">
          {isDeclined ? (
            <div className="path-terminal">
              <span>✕</span>
              <span>Funding Declined</span>
            </div>
          ) : (
            <div className="pathwrap">
              <div className="path sm">
                {linearStatuses.map((s, i) => (
                  <div
                    key={s}
                    className={`path-step wrap2${i < linearIndex ? ' done' : i === linearIndex ? ' now' : ''}`}
                  >
                    {wrapLabel(WIOA_FUNDING_STATUS_LABEL[s])}
                  </div>
                ))}
              </div>
            </div>
          )}

          <FundingPipelineCard courseCase={courseCase} />
          <div style={{ height: 1, background: 'var(--nfcap-border)', margin: '14px 0' }} />
          <FundingDetailsSection courseCase={courseCase} />
        </div>
      )}
    </div>
  );
}

/** Replaces the old FundingAdvanceControl's disconnected status dropdown (2026-11-29,
 * docs/plans/coordinator-status-gating-kickoff.md "funding gate" follow-up — user picked the
 * horizontal-stepper direction from the 3-option UX comparison, locked in as Option A). Sits
 * directly under the pipeline chevrons (`FundingSection`'s existing `.pathwrap`/`.path sm` —
 * unchanged, it's already the shared horizontal pipeline visual used by the eligibility status
 * card too, so it isn't touched here) and shows exactly the fields that gate the one reachable
 * forward transition: `GatedField` (below) collapses an already-filled one to read-only, an empty
 * one renders as a normal input — always unlocked here, since by definition everything this card
 * renders belongs to the stage that's actually reachable next. One button saves those fields and
 * advances in the same action, via `updateWioaFunding` then `advanceWioaFundingStatus` — no more
 * "fill a hidden form, then separately pick a status from a dropdown." Declining is a secondary,
 * always-available action (`getFundingStatusBlockReason` never blocks FUNDING_DECLINED). */
function FundingPipelineCard({ courseCase }: { courseCase: FundingRequest }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const funding = courseCase.funding;
  const auth = funding?.authorization;
  const options = nextFundingStatusOptions(courseCase.status);
  const nextStatus = options.find((s) => s !== 'FUNDING_DECLINED');
  const [error, setError] = useState('');
  const [scheduleAppointment, setScheduleAppointment] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [notes, setNotes] = useState('');

  // Prefilled with the course title until a real answer on what this field represents comes back
  // (docs/plans/coordinator-status-gating-kickoff.md, Finding 4 — still an open product question
  // as of 2026-11-30) — the course name is the only thing anyone can type here today anyway, so
  // defaulting to it saves a redundant retype rather than leaving the field blank.
  const [trainingProgram, setTrainingProgram] = useState(
    funding?.trainingProgram ?? courseCase.courseTitle ?? '',
  );
  const [etplProviderConfirmed, setEtplProviderConfirmed] = useState(
    funding?.etplProviderConfirmed ?? false,
  );
  const [requestedAmount, setRequestedAmount] = useState(
    funding?.requestedAmount != null ? String(funding.requestedAmount) : '',
  );
  const [submittedAt, setSubmittedAt] = useState(toDatetimeLocal(funding?.submittedAt));
  const [caseManagerNotifiedAt, setCaseManagerNotifiedAt] = useState(
    toDatetimeLocal(funding?.caseManagerNotifiedAt),
  );
  const [fundingReviewStatus, setFundingReviewStatus] = useState(
    funding?.fundingReviewStatus ?? '',
  );
  const [itaIssuedAt, setItaIssuedAt] = useState(toDatetimeLocal(auth?.itaIssuedAt));
  const [approvedAmount, setApprovedAmount] = useState(
    auth?.approvedAmount != null ? String(auth.approvedAmount) : '',
  );
  const [approvalDate, setApprovalDate] = useState(toDateInput(auth?.approvalDate));
  const [authorizationStatus, setAuthorizationStatus] = useState(auth?.status ?? '');
  const [trainingStartDate, setTrainingStartDate] = useState(toDateInput(auth?.trainingStartDate));

  if (options.length === 0) {
    return (
      <p className="path-current" style={{ marginTop: 10 }}>
        This funding request is closed — no further status change is possible.
      </p>
    );
  }
  if (!nextStatus) return null;
  // Rebound to a definitely-typed const — `advance`/`decline` below are closures, and TS doesn't
  // carry the `!nextStatus` narrowing above through a nested function declaration's own body.
  const targetStatus: WioaFundingStatus = nextStatus;

  // requestStatus isn't edited here or gated by anything — the shared pass-through baseline
  // carries it unchanged, same reasoning as every other `updateWioaFunding` caller. Every other
  // field below (including the 5 widened 2026-11-30 to be hard-required — see
  // getFundingStatusBlockReason's own comment) is owned by whichever stage's card is showing it.
  const mergedFields: WioaFundingFields = {
    ...buildFullFundingFields(funding),
    trainingProgram: trainingProgram || undefined,
    etplProviderConfirmed,
    requestedAmount: requestedAmount ? Number(requestedAmount) : undefined,
    submittedAt: submittedAt || undefined,
    caseManagerNotifiedAt: caseManagerNotifiedAt || undefined,
    fundingReviewStatus: fundingReviewStatus || undefined,
    itaIssuedAt: itaIssuedAt || undefined,
    approvedAmount: approvedAmount ? Number(approvedAmount) : undefined,
    approvalDate: approvalDate || undefined,
    trainingStartDate: trainingStartDate || undefined,
    authorizationStatus: authorizationStatus || undefined,
  };
  const sequencingBlockReason = getFundingSequencingBlockReason(mergedFields);
  const statusBlockReason = getFundingStatusBlockReason(
    {
      trainingProgram: mergedFields.trainingProgram ?? null,
      etplProviderConfirmed: mergedFields.etplProviderConfirmed ?? null,
      requestedAmount: mergedFields.requestedAmount ?? null,
      submittedAt: mergedFields.submittedAt ?? null,
      caseManagerNotifiedAt: mergedFields.caseManagerNotifiedAt ?? null,
      fundingReviewStatus: mergedFields.fundingReviewStatus ?? null,
      itaIssuedAt: mergedFields.itaIssuedAt ?? null,
      approvedAmount: mergedFields.approvedAmount ?? null,
      approvalDate: mergedFields.approvalDate ?? null,
      trainingStartDate: mergedFields.trainingStartDate ?? null,
    },
    nextStatus,
  );
  const blockReason = sequencingBlockReason || statusBlockReason;

  function advance() {
    setError('');
    startTransition(async () => {
      const saveResult = await updateWioaFunding(courseCase.id, mergedFields);
      if (!saveResult.ok) {
        setError(saveResult.error);
        return;
      }
      const advanceResult = await advanceWioaFundingStatus(
        courseCase.id,
        targetStatus,
        scheduleAppointment && scheduledAt ? { scheduledAt, notes: notes || undefined } : undefined,
      );
      if (!advanceResult.ok) {
        setError(advanceResult.error);
        return;
      }
      toast.success('Funding status updated');
      router.refresh();
    });
  }

  function decline() {
    setError('');
    startTransition(async () => {
      const result = await advanceWioaFundingStatus(courseCase.id, 'FUNDING_DECLINED');
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('Funding declined');
      router.refresh();
    });
  }

  return (
    <div style={{ marginTop: 10 }} className="flex flex-col gap-3">
      <p className="text-sm font-medium text-[var(--ink)]">
        Advance to &quot;{WIOA_FUNDING_STATUS_LABEL[nextStatus]}&quot;
      </p>

      {nextStatus === 'TRAINING_AUTHORIZATION_PENDING' && (
        <>
          <GatedField
            label="Training program"
            value={trainingProgram}
            locked={false}
            display={(v) => v}
          >
            <Field label="Training program" htmlFor={`pcTrainingProgram-${courseCase.id}`}>
              <Input
                id={`pcTrainingProgram-${courseCase.id}`}
                value={trainingProgram}
                onChange={(e) => setTrainingProgram(e.target.value)}
              />
            </Field>
          </GatedField>
          <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              checked={etplProviderConfirmed}
              onChange={(e) => setEtplProviderConfirmed(e.target.checked)}
            />
            ETPL provider confirmed
          </label>
          <div className="flex gap-4 items-start flex-wrap">
            <GatedField
              label="Requested amount"
              value={requestedAmount}
              locked={false}
              display={(v) => formatMoney(Number(v)) ?? v}
              className="flex-1 min-w-[220px]"
            >
              <Field
                label="Requested amount"
                htmlFor={`pcRequestedAmount-${courseCase.id}`}
                className="w-48"
              >
                <div className="relative">
                  <span
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-[15px]"
                    style={{ left: '14px', color: 'var(--ink-muted)' }}
                  >
                    $
                  </span>
                  <Input
                    id={`pcRequestedAmount-${courseCase.id}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={requestedAmount}
                    onChange={(e) => setRequestedAmount(e.target.value)}
                    style={{ paddingLeft: '28px' }}
                  />
                </div>
              </Field>
            </GatedField>
            <GatedField
              label="Request submitted at"
              value={submittedAt}
              locked={false}
              display={formatDate}
              className="flex-1 min-w-[220px]"
            >
              <Field
                label="Request submitted at"
                htmlFor={`pcSubmittedAt-${courseCase.id}`}
                className="w-64"
              >
                <DateTimeField
                  id={`pcSubmittedAt-${courseCase.id}`}
                  name="datetime"
                  value={submittedAt}
                  onChange={setSubmittedAt}
                />
              </Field>
            </GatedField>
          </div>
        </>
      )}

      {nextStatus === 'TUITION_APPROVED' && (
        <>
          <div className="flex gap-4 items-start flex-wrap">
            <GatedField
              label="Case manager notified at"
              value={caseManagerNotifiedAt}
              locked={false}
              display={formatDate}
              className="flex-1 min-w-[220px]"
            >
              <Field
                label="Case manager notified at"
                htmlFor={`pcCaseManagerNotifiedAt-${courseCase.id}`}
                className="w-64"
              >
                <DateTimeField
                  id={`pcCaseManagerNotifiedAt-${courseCase.id}`}
                  name="datetime"
                  value={caseManagerNotifiedAt}
                  onChange={setCaseManagerNotifiedAt}
                />
              </Field>
            </GatedField>
            <GatedField
              label="Funding review status"
              value={fundingReviewStatus}
              locked={false}
              display={(v) => v}
              className="flex-1 min-w-[220px]"
            >
              <Field
                label="Funding review status"
                htmlFor={`pcFundingReviewStatus-${courseCase.id}`}
                className="flex-1 min-w-[200px]"
              >
                {/* disabled is `pending` only, not `blockReason` — found 2026-12-01: gating this
                    trigger on the same blockReason that requires this field to be filled made it
                    permanently unclickable (the one way to clear the block was disabled by the
                    block itself). blockReason still correctly disables the Continue button below;
                    it must not also disable the fields needed to satisfy it. */}
                <Select value={fundingReviewStatus} onValueChange={setFundingReviewStatus}>
                  <SelectTrigger
                    id={`pcFundingReviewStatus-${courseCase.id}`}
                    className="w-full"
                    disabled={pending}
                  >
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {approvalStatusSelectOptions(fundingReviewStatus).map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </GatedField>
          </div>
          <div className="flex gap-4 items-start flex-wrap">
            <GatedField
              label="ITA issued at"
              value={itaIssuedAt}
              locked={false}
              display={formatDate}
              className="flex-1 min-w-[220px]"
            >
              <Field label="ITA issued at" htmlFor={`pcIta-${courseCase.id}`} className="w-64">
                <DateTimeField
                  id={`pcIta-${courseCase.id}`}
                  name="datetime"
                  value={itaIssuedAt}
                  onChange={setItaIssuedAt}
                />
              </Field>
            </GatedField>
            <GatedField
              label="Approved amount"
              value={approvedAmount}
              locked={false}
              display={(v) => formatMoney(Number(v)) ?? v}
              className="flex-1 min-w-[220px]"
            >
              <Field label="Approved amount" htmlFor={`pcAmount-${courseCase.id}`} className="w-48">
                <div className="relative">
                  <span
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-[15px]"
                    style={{ left: '14px', color: 'var(--ink-muted)' }}
                  >
                    $
                  </span>
                  <Input
                    id={`pcAmount-${courseCase.id}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    style={{ paddingLeft: '28px' }}
                  />
                </div>
                {/* A native <datalist> suggestion here only ever showed the bare number (e.g.
                    "1200") with no label explaining where it came from — confusing to a
                    coordinator who didn't type it themselves, and datalist's own `label`
                    attribute isn't rendered consistently across browsers to fix that. An explicit,
                    labeled button gives the same one-click fill with none of that ambiguity
                    (2026-11-30). */}
                {funding?.requestedAmount != null &&
                  approvedAmount !== String(funding.requestedAmount) && (
                    <button
                      type="button"
                      onClick={() => setApprovedAmount(String(funding.requestedAmount))}
                      className="mt-1.5 self-start text-xs text-[var(--nfcap-accent)] hover:underline"
                    >
                      Use requested amount ({formatMoney(funding.requestedAmount)})
                    </button>
                  )}
              </Field>
            </GatedField>
          </div>
          <div className="flex gap-4 items-start flex-wrap">
            <GatedField
              label="Approval date"
              value={approvalDate}
              locked={false}
              display={formatDate}
              className="flex-1 min-w-[220px]"
            >
              <Field
                label="Approval date"
                htmlFor={`pcApprovalDate-${courseCase.id}`}
                className="w-48"
              >
                <Input
                  id={`pcApprovalDate-${courseCase.id}`}
                  type="date"
                  value={approvalDate}
                  onChange={(e) => setApprovalDate(e.target.value)}
                />
              </Field>
            </GatedField>
            {/* Wrapped in GatedField (2026-12-01) to match every other pre-filled field in this
                card — previously this was a bare always-open Field, so once a value existed it
                still rendered the full label+dropdown box instead of collapsing to the same
                compact "label — value" row its sibling (Approval date) does, which broke when the
                two sat side by side in this row (one compact, one not). Optional, so `locked` stays
                false — an empty value still opens for editing same as before. */}
            <GatedField
              label="Authorization status (optional)"
              value={authorizationStatus}
              locked={false}
              display={(v) => v}
              className="flex-1 min-w-[220px]"
            >
              <Field
                label="Authorization status (optional)"
                htmlFor={`pcAuthStatus-${courseCase.id}`}
                className="flex-1 min-w-[200px]"
              >
                {/* disabled is `pending` only, not `blockReason` — see fundingReviewStatus above. */}
                <Select value={authorizationStatus} onValueChange={setAuthorizationStatus}>
                  <SelectTrigger
                    id={`pcAuthStatus-${courseCase.id}`}
                    className="w-full"
                    disabled={pending}
                  >
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {approvalStatusSelectOptions(authorizationStatus).map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </GatedField>
          </div>
        </>
      )}

      {nextStatus === 'APPRENTICESHIP_ENROLLMENT_COMPLETE' && (
        <GatedField
          label="Training start date"
          value={trainingStartDate}
          locked={false}
          display={formatDate}
        >
          <Field
            label="Training start date"
            htmlFor={`pcTrainingStart-${courseCase.id}`}
            className="w-48"
          >
            <Input
              id={`pcTrainingStart-${courseCase.id}`}
              type="date"
              value={trainingStartDate}
              onChange={(e) => setTrainingStartDate(e.target.value)}
            />
          </Field>
        </GatedField>
      )}

      {(error || blockReason) && (
        <p className="text-sm" style={{ color: 'var(--ink-error, #b91c1c)' }}>
          {error || blockReason}
        </p>
      )}

      <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
        <input
          type="checkbox"
          checked={scheduleAppointment}
          onChange={(e) => setScheduleAppointment(e.target.checked)}
        />
        Schedule a follow-up appointment
      </label>

      {scheduleAppointment && (
        <>
          <div className="flex gap-4 items-start flex-wrap">
            <Field
              label="Appointment date/time"
              htmlFor={`pcAppt-${courseCase.id}`}
              className="w-64 flex-none"
            >
              <DateTimeField
                id={`pcAppt-${courseCase.id}`}
                name="datetime"
                value={scheduledAt}
                onChange={setScheduledAt}
              />
            </Field>
            <Field
              label="Notes (optional)"
              htmlFor={`pcApptNotes-${courseCase.id}`}
              className="flex-1 min-w-[200px]"
            >
              <Textarea
                id={`pcApptNotes-${courseCase.id}`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
              />
            </Field>
          </div>
        </>
      )}

      <div className="flex gap-2">
        <Button size="sm" disabled={!!blockReason || pending} onClick={advance} className="w-fit">
          {pending ? 'Saving…' : `Save & advance to ${WIOA_FUNDING_STATUS_LABEL[nextStatus]} →`}
        </Button>
        <Button size="sm" variant="ghost" onClick={decline} disabled={pending} className="w-fit">
          Decline funding
        </Button>
      </div>
    </div>
  );
}

/** One of three states per field, computed purely from its own value and lock, no step index or
 * wizard chrome (docs/plans/coordinator-status-gating-kickoff.md, Finding 3's hide-vs-disable
 * scope correction): collapsed read-only (has a value — shown regardless of lock, so a stray
 * historical value is never hidden), active editable (empty, unlocked — the one thing to fill
 * next), or hidden (empty, still locked). `children` is the field's normal editable `<Field>`.
 *
 * The collapsed row carries its own edit control (`forceOpen`, found missing 2026-11-29 — a
 * coordinator could reach a dead end with no way back: the instant any field went from empty to
 * filled, even from a single keystroke before Save, it permanently swapped to this read-only row
 * with nothing to click). Icon-only (no "Edit" label, per 2026-11-29 feedback) — same
 * `Icon name="edit" className="size-3.5"` glyph this codebase already uses elsewhere (e.g.
 * CriterionReviewView.tsx, CurriculumBuilderView.tsx), with an `aria-label` carrying the text
 * instead. Always visible, not hover-only, same as this page's own static "Edit" button on
 * FundingDetailsSection. */
function GatedField({
  label,
  value,
  locked,
  display,
  children,
  className,
}: {
  label: string;
  value: string;
  locked: boolean;
  display: (raw: string) => string;
  children: ReactNode;
  /** Applied to the compact "label — value" row only (not to `children`, which size themselves —
   * see each `Field`'s own `className`). Needed when two GatedFields sit side by side in a flex
   * row (2026-12-01): that row's compact display is `justify-between`, which needs a real width to
   * space label and value apart — left to shrink-to-fit next to a sibling, label and value render
   * flush against each other with no gap at all. Give every paired GatedField a `min-w-[...]` here
   * matching (or a little past) its open-state `Field`'s width. */
  className?: string;
}) {
  const [forceOpen, setForceOpen] = useState(false);
  // 2026-12-04 fix: collapse only for a value the field already had when the form opened (e.g. a
  // value carried over from an earlier session) — not for one the user is typing right now. Without
  // this, `value` turns truthy on the very first keystroke and the input collapses to the read-only
  // row mid-type, every time, for any field that starts empty.
  const [hadValueOnMount] = useState(() => Boolean(value));

  if (hadValueOnMount && value && !forceOpen) {
    return (
      <div className={cn('flex items-center justify-between text-sm gap-3', className)}>
        <span className="text-[var(--ink-muted)]">{label}</span>
        <span className="flex items-center gap-3">
          <span className="text-[var(--ink)] font-medium">{display(value)}</span>
          <button
            type="button"
            onClick={() => setForceOpen(true)}
            aria-label={`Edit ${label}`}
            className="text-[var(--nfcap-accent)]"
          >
            <Icon name="edit" className="size-3.5" />
          </button>
        </span>
      </div>
    );
  }
  if (!value && locked) return null;
  return <>{children}</>;
}

/** A recorded field in FundingDetailsSection's read-only summary — found 2026-11-30: the single
 * whole-form "Edit" link (now removed, along with FundingDetailsForm) forced reopening every
 * field just to fix one. Each row now edits only itself, same pencil-icon pattern as GatedField
 * (not reused directly — GatedField's own `locked` concept doesn't apply here, there's no pipeline
 * gate on these fields) and the same "has a value" visibility rule as before: only rendered by the
 * caller when the field already has a value, so a never-filled field still stays hidden — this
 * component only ever handles the already-recorded case. Saves the full merged snapshot via
 * `buildFullFundingFields`, same pass-through reasoning every other `updateWioaFunding` caller
 * uses, so editing one field here can't wipe any other. */
function EditableSummaryField({
  courseCase,
  label,
  initialValue,
  display,
  toFieldOverrides,
  renderInput,
}: {
  courseCase: FundingRequest;
  label: string;
  initialValue: string;
  display: (raw: string) => string;
  toFieldOverrides: (raw: string) => Partial<WioaFundingFields>;
  renderInput: (
    value: string,
    onChange: (v: string) => void,
    // HTMLButtonElement included for Radix's SelectTrigger (two of this field's renderInput
    // callers wire a Select, not an <input>).
    onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>) => void,
  ) => ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [forceOpen, setForceOpen] = useState(false);
  const [value, setValue] = useState(initialValue);

  function save() {
    startTransition(async () => {
      const result = await updateWioaFunding(courseCase.id, {
        ...buildFullFundingFields(courseCase.funding),
        ...toFieldOverrides(value),
      });
      if (!result.ok) {
        showActionError(result.error);
        return;
      }
      toast.success('Saved');
      // Found 2026-11-30: without this the row stayed open after a successful save (nothing here
      // ever unmounts it the way FundingPipelineCard's own fields get unmounted by a stage
      // advancing) — it looked like the save silently did nothing, including on Enter.
      setForceOpen(false);
      router.refresh();
    });
  }

  function cancel() {
    setValue(initialValue);
    setForceOpen(false);
  }

  if (!forceOpen) {
    return (
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--ink-muted)]">{label}</span>
        <span className="flex items-center gap-3">
          <span className="text-[var(--ink)] font-medium">{display(value)}</span>
          <button
            type="button"
            onClick={() => setForceOpen(true)}
            aria-label={`Edit ${label}`}
            className="text-[var(--nfcap-accent)]"
          >
            <Icon name="edit" className="size-3.5" />
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {renderInput(value, setValue, (e) => handleEnterToSubmit(e, save, pending))}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={pending} className="w-fit">
          {pending ? 'Saving…' : 'Save'}
        </Button>
        <Button size="sm" variant="ghost" onClick={cancel} disabled={pending} className="w-fit">
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Same pencil pattern as EditableSummaryField, specialized for the one boolean field
 * (ETPL provider confirmed) — a checkbox is its own editor, so there's no separate open/closed
 * state: the pencil toggles and saves in the same click. */
function EditableBooleanSummaryField({
  courseCase,
  label,
}: {
  courseCase: FundingRequest;
  label: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const result = await updateWioaFunding(courseCase.id, {
        ...buildFullFundingFields(courseCase.funding),
        etplProviderConfirmed: !courseCase.funding?.etplProviderConfirmed,
      });
      if (!result.ok) {
        showActionError(result.error);
        return;
      }
      toast.success('Saved');
      router.refresh();
    });
  }

  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-[var(--ink-muted)]">{label}</span>
      <span className="flex items-center gap-3">
        <span className="text-[var(--ink)] font-medium">Yes</span>
        <button
          type="button"
          onClick={toggle}
          disabled={pending}
          aria-label={`Edit ${label}`}
          className="text-[var(--nfcap-accent)]"
        >
          <Icon name="edit" className="size-3.5" />
        </button>
      </span>
    </div>
  );
}

function FundingDetailsSection({ courseCase }: { courseCase: FundingRequest }) {
  const funding = courseCase.funding;
  const auth = funding?.authorization;

  return (
    <div>
      <div className="grp">
        <div className="grp-h">
          <span>Training request</span>
        </div>
        {funding?.trainingProgram && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Training program"
            initialValue={funding.trainingProgram}
            display={(v) => v}
            toFieldOverrides={(v) => ({ trainingProgram: v || undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field label="Training program" htmlFor={`sumTrainingProgram-${courseCase.id}`}>
                <Input
                  id={`sumTrainingProgram-${courseCase.id}`}
                  value={value}
                  onChange={(e) => onChange(e.target.value)}
                  onKeyDown={onKeyDown}
                />
              </Field>
            )}
          />
        )}
        {funding?.etplProviderConfirmed && (
          <EditableBooleanSummaryField courseCase={courseCase} label="ETPL provider confirmed" />
        )}
        {funding?.submittedAt && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Submitted"
            initialValue={toDatetimeLocal(funding.submittedAt)}
            display={formatDate}
            toFieldOverrides={(v) => ({ submittedAt: v || undefined })}
            renderInput={(value, onChange) => (
              <Field label="Submitted" htmlFor={`sumSubmittedAt-${courseCase.id}`} className="w-64">
                <DateTimeField
                  id={`sumSubmittedAt-${courseCase.id}`}
                  name="datetime"
                  value={value}
                  onChange={onChange}
                />
              </Field>
            )}
          />
        )}
        {funding?.caseManagerNotifiedAt && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Case manager notified"
            initialValue={toDatetimeLocal(funding.caseManagerNotifiedAt)}
            display={formatDate}
            toFieldOverrides={(v) => ({ caseManagerNotifiedAt: v || undefined })}
            renderInput={(value, onChange) => (
              <Field
                label="Case manager notified"
                htmlFor={`sumCaseManagerNotifiedAt-${courseCase.id}`}
                className="w-64"
              >
                <DateTimeField
                  id={`sumCaseManagerNotifiedAt-${courseCase.id}`}
                  name="datetime"
                  value={value}
                  onChange={onChange}
                />
              </Field>
            )}
          />
        )}
        {funding?.requestedAmount != null && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Requested amount"
            initialValue={String(funding.requestedAmount)}
            display={(v) => formatMoney(Number(v)) ?? v}
            toFieldOverrides={(v) => ({ requestedAmount: v ? Number(v) : undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field
                label="Requested amount"
                htmlFor={`sumRequestedAmount-${courseCase.id}`}
                className="w-48"
              >
                <div className="relative">
                  <span
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-[15px]"
                    style={{ left: '14px', color: 'var(--ink-muted)' }}
                  >
                    $
                  </span>
                  <Input
                    id={`sumRequestedAmount-${courseCase.id}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={onKeyDown}
                    style={{ paddingLeft: '28px' }}
                  />
                </div>
              </Field>
            )}
          />
        )}
        {funding?.fundingReviewStatus && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Funding review status"
            initialValue={funding.fundingReviewStatus}
            display={(v) => v}
            toFieldOverrides={(v) => ({ fundingReviewStatus: v || undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field
                label="Funding review status"
                htmlFor={`sumFundingReviewStatus-${courseCase.id}`}
              >
                {/* Radix intercepts Enter to pick the highlighted item while the listbox is open,
                    so the shared Enter-to-submit behavior only applies once the trigger itself is
                    focused and the popover is closed; no clean way to also submit mid-selection. */}
                <Select value={value} onValueChange={onChange}>
                  <SelectTrigger
                    id={`sumFundingReviewStatus-${courseCase.id}`}
                    className="w-full"
                    onKeyDown={onKeyDown}
                  >
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {approvalStatusSelectOptions(value).map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          />
        )}
      </div>

      <div className="grp">
        <div className="grp-h">
          <span>Authorization</span>
        </div>
        {auth?.itaIssuedAt && (
          <EditableSummaryField
            courseCase={courseCase}
            label="ITA issued"
            initialValue={toDatetimeLocal(auth.itaIssuedAt)}
            display={formatDate}
            toFieldOverrides={(v) => ({ itaIssuedAt: v || undefined })}
            renderInput={(value, onChange) => (
              <Field
                label="ITA issued at"
                htmlFor={`sumItaIssuedAt-${courseCase.id}`}
                className="w-64"
              >
                <DateTimeField
                  id={`sumItaIssuedAt-${courseCase.id}`}
                  name="datetime"
                  value={value}
                  onChange={onChange}
                />
              </Field>
            )}
          />
        )}
        {auth?.approvedAmount != null && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Approved amount"
            initialValue={String(auth.approvedAmount)}
            display={(v) => formatMoney(Number(v)) ?? v}
            toFieldOverrides={(v) => ({ approvedAmount: v ? Number(v) : undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field
                label="Approved amount"
                htmlFor={`sumApprovedAmount-${courseCase.id}`}
                className="w-48"
              >
                <div className="relative">
                  <span
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-[15px]"
                    style={{ left: '14px', color: 'var(--ink-muted)' }}
                  >
                    $
                  </span>
                  <Input
                    id={`sumApprovedAmount-${courseCase.id}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={onKeyDown}
                    style={{ paddingLeft: '28px' }}
                  />
                </div>
              </Field>
            )}
          />
        )}
        {auth?.approvalDate && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Approval date"
            initialValue={toDateInput(auth.approvalDate)}
            display={formatDate}
            toFieldOverrides={(v) => ({ approvalDate: v || undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field
                label="Approval date"
                htmlFor={`sumApprovalDate-${courseCase.id}`}
                className="w-48"
              >
                <Input
                  id={`sumApprovalDate-${courseCase.id}`}
                  type="date"
                  value={value}
                  onChange={(e) => onChange(e.target.value)}
                  onKeyDown={onKeyDown}
                />
              </Field>
            )}
          />
        )}
        {auth?.trainingStartDate && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Training start date"
            initialValue={toDateInput(auth.trainingStartDate)}
            display={formatDate}
            toFieldOverrides={(v) => ({ trainingStartDate: v || undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field
                label="Training start date"
                htmlFor={`sumTrainingStartDate-${courseCase.id}`}
                className="w-48"
              >
                <Input
                  id={`sumTrainingStartDate-${courseCase.id}`}
                  type="date"
                  value={value}
                  onChange={(e) => onChange(e.target.value)}
                  onKeyDown={onKeyDown}
                />
              </Field>
            )}
          />
        )}
        {auth?.status && (
          <EditableSummaryField
            courseCase={courseCase}
            label="Authorization status"
            initialValue={auth.status}
            display={(v) => v}
            toFieldOverrides={(v) => ({ authorizationStatus: v || undefined })}
            renderInput={(value, onChange, onKeyDown) => (
              <Field
                label="Authorization status"
                htmlFor={`sumAuthorizationStatus-${courseCase.id}`}
              >
                {/* See fundingReviewStatus above re: Enter-to-submit being on the trigger only. */}
                <Select value={value} onValueChange={onChange}>
                  <SelectTrigger
                    id={`sumAuthorizationStatus-${courseCase.id}`}
                    className="w-full"
                    onKeyDown={onKeyDown}
                  >
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {approvalStatusSelectOptions(value).map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          />
        )}
      </div>
    </div>
  );
}

/** 2026-12-04 gap fix — picking "Rescheduled" above used to be a dead end: the Continue button
 * stays blocked (correctly — the learner hasn't attended yet) but nothing else happened, so no new
 * time was ever captured and the learner's Appointments view kept showing the original, now-missed
 * time. Rendered right under the outcome dropdown in both the coordinator and partner forms (same
 * component, not duplicated JSX) — its own save action, independent of the blocked Continue
 * button, calling `rescheduleOrientationAppointment` directly. */
function RescheduleOrientationField({
  wioaCaseId,
  idPrefix,
  onSaved,
}: {
  wioaCaseId: string;
  idPrefix: string;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [scheduledAt, setScheduledAt] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  function save() {
    if (!scheduledAt) return;
    setError('');
    startTransition(async () => {
      const result = await rescheduleOrientationAppointment(
        wioaCaseId,
        scheduledAt,
        notes || undefined,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('Orientation rescheduled');
      onSaved();
      router.refresh();
    });
  }

  return (
    <div className="appt-form" style={{ marginTop: 12, marginBottom: 12, maxWidth: 560 }}>
      <div className="appt-row">
        <Field label="New date" htmlFor={`${idPrefix}RescheduleAt`}>
          <DateTimeField
            id={`${idPrefix}RescheduleAt`}
            name="rescheduleDate"
            part="date"
            value={scheduledAt}
            onChange={setScheduledAt}
          />
        </Field>
        <Field label="New time" htmlFor={`${idPrefix}RescheduleTime`}>
          <DateTimeField
            id={`${idPrefix}RescheduleTime`}
            name="rescheduleTime"
            part="time"
            value={scheduledAt}
            onChange={setScheduledAt}
          />
        </Field>
      </div>
      <Field label="Notes (optional)" htmlFor={`${idPrefix}RescheduleNotes`}>
        <Textarea
          id={`${idPrefix}RescheduleNotes`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
        />
      </Field>
      {error && (
        <p className="text-sm" style={{ color: 'var(--ink-error, #b91c1c)' }}>
          {error}
        </p>
      )}
      <Button size="sm" disabled={!scheduledAt || pending} onClick={save} className="w-fit">
        {pending ? 'Saving…' : 'Save new time'}
      </Button>
    </div>
  );
}

/** DEMO-1 item 3 — the eligibility advance control, docked directly with the path it drives
 * instead of living in the old Status history tab. */
/** The live "you are here" card docked under the current phase's step row
 * (`EligibilityPhasePanel` above) — always expanded now, no more click-to-reveal "Advance" button
 * (temp_ss/mockups/WIOA-PIPELINE-I-unified-step-component.html shows the advance form open by
 * default under the "You are here" step). Only ever rendered for a non-terminal status —
 * `EligibilityPhasePanel` shows its own message instead once the case reaches WIOA_ELIGIBLE, and
 * `EligibilitySection` replaces the whole tab strip for CLOSED_INELIGIBLE — so `options.length`
 * is never actually 0 here; kept as a no-form fallback anyway rather than assumed unreachable. */
/** "Waiting on / Your turn" band — answers "whose turn is it, and for how long?" before any detail.
 * Days are counted from the latest history entry for the current status. */
function WhoActsBand({ wioaCase }: { wioaCase: WioaCaseDetail }) {
  const [now] = useState(() => Date.now());
  const owner = WIOA_ELIGIBILITY_STATUS_OWNER[wioaCase.status];
  const mine = owner === 'Coordinator';
  const since = [...wioaCase.statusHistory].reverse().find((h) => h.status === wioaCase.status);
  const days = since
    ? Math.max(0, Math.floor((now - new Date(since.changedAt).getTime()) / 86_400_000))
    : null;
  const avatar = owner === 'Workforce board' ? 'WB' : owner === 'Learner' ? 'L' : 'You';
  return (
    <div className={`who-band${mine ? ' mine' : ''}`}>
      <div className="who-av">{avatar}</div>
      <div className="who-txt">
        <div className="who-k">{mine ? 'Your turn' : 'Waiting on'}</div>
        <div className="who-n">{mine ? 'You' : owner}</div>
        <div className="who-s">{WIOA_ELIGIBILITY_STATUS_STAFF_NEXT_STEP[wioaCase.status]}</div>
      </div>
      {days !== null && (
        <span className={`who-age${days >= 14 ? ' stalled' : ''}`}>Day {days} in this stage</span>
      )}
    </div>
  );
}

/** Whether the learner's outreach email actually went out — read from the communication log, not
 * inferred from the status (a status can be advanced by hand with no email ever sent). "Sent" means
 * the email provider accepted it; bounces/complaints arrive later via the Resend webhook. */
function OutreachEmailRow({ wioaCase }: { wioaCase: WioaCaseDetail }) {
  const stage = wioaCase.status;
  if (!['WORKFORCE_BOARD_MATCHED', 'INITIAL_CONTACT_SENT', 'AWAITING_RESPONSE'].includes(stage)) {
    return null;
  }
  const mail = wioaCase.communications.find((c) => c.channel === 'EMAIL' && !c.courseId);
  const tone = !mail ? 'pending' : mail.status === 'SENT' ? 'success' : 'danger';
  const label = !mail
    ? stage === 'WORKFORCE_BOARD_MATCHED'
      ? 'Not sent yet'
      : 'No email on record'
    : { SENT: 'Sent', FAILED: 'Failed', BOUNCED: 'Bounced', COMPLAINED: 'Marked as spam' }[
        mail.status
      ];
  return (
    <div className="etpl-row">
      <span className="etpl-k">Outreach email</span>
      <Badge
        tone={tone}
        title={
          mail
            ? undefined
            : stage === 'WORKFORCE_BOARD_MATCHED'
              ? 'The learner sends this from their Funding page.'
              : 'The status was advanced by hand — no send was logged.'
        }
      >
        {label}
      </Badge>
      {mail && (
        <span className="etpl-v muted-v">{`To ${mail.recipient} · ${formatDate(mail.sentAt)}`}</span>
      )}
    </div>
  );
}

/** Schedule-an-appointment fields for the coordinator's stage card: separate date + time, quick-pick
 * dates, notes, and a preview of what the learner will see. Value stays one `yyyy-MM-ddTHH:mm` string
 * so the advance action is unchanged. Scheduling only creates the Appointment record — no email. */
function AppointmentFields({
  type,
  board,
  scheduledAt,
  setScheduledAt,
  notes,
  setNotes,
}: {
  type: AppointmentType;
  board: string | null;
  scheduledAt: string;
  setScheduledAt: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
}) {
  const time = scheduledAt.split('T')[1] ?? '';
  const set = (d: string, t: string) => setScheduledAt(d ? `${d}T${t || '10:00'}` : '');
  const quick = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    set(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      time,
    );
  };
  const when = scheduledAt
    ? new Date(scheduledAt).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;
  return (
    <div className="appt">
      <div className="appt-form">
        <div className="appt-row">
          <Field label="Date" htmlFor="apptDate">
            <DateTimeField
              id="apptDate"
              name="apptDate"
              part="date"
              value={scheduledAt}
              onChange={setScheduledAt}
            />
          </Field>
          <Field label="Time" htmlFor="apptTime">
            <DateTimeField
              id="apptTime"
              name="apptTime"
              part="time"
              value={scheduledAt}
              onChange={setScheduledAt}
            />
          </Field>
        </div>
        <div className="appt-chips">
          {[
            ['Tomorrow', 1],
            ['In 3 days', 3],
            ['In 1 week', 7],
            ['In 2 weeks', 14],
          ].map(([label, days]) => (
            <button
              key={label}
              type="button"
              className="appt-chip"
              onClick={() => quick(days as number)}
            >
              {label}
            </button>
          ))}
        </div>
        <Field
          label="Notes (optional)"
          htmlFor="apptNotes"
          hint="Shown to the learner. Don't include SSNs."
        >
          <Textarea
            id="apptNotes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />
        </Field>
      </div>
      <div className="appt-pv">
        <div className="appt-pv-k">What the learner will see</div>
        {when ? (
          <>
            <div className="appt-pv-t">{APPOINTMENT_TYPE_LABEL[type] ?? type}</div>
            <div className="appt-pv-w">{when}</div>
            {board && <div className="appt-pv-s">{board}</div>}
            {notes.trim() && <div className="appt-pv-n">“{notes.trim()}”</div>}
          </>
        ) : (
          <div className="appt-pv-s">Pick a date and time to see the preview.</div>
        )}
        <div className="appt-pv-s" style={{ marginTop: 12 }}>
          Appears under Appointments and on their calendar. Nothing is sent by email.
        </div>
      </div>
    </div>
  );
}

function CurrentStatusCard({
  wioaCase,
  isCoordinator,
  canGoBack,
  onGoBack,
}: {
  wioaCase: WioaCaseDetail;
  isCoordinator: boolean;
  /** Whether there's an earlier phase to view — false on Registration, the first phase, same
   * `currentPhaseIndex > 0` check `EligibilityTabsHeader`'s own tabs use to disable themselves. */
  canGoBack?: boolean;
  /** Jumps the shared phase-tab selection back one phase (2026-12-01) — this is a read-only
   * review, the same "click a completed phase to review it" readback the tabs above already do,
   * not a real status reversal. That's a separate, genuinely unbuilt feature (no backend action
   * exists to undo a transition — `WioaStatusHistory` is append-only) still flagged as needing its
   * own product decision; this button was a dead `disabled` stub pointing at that unbuilt feature
   * when what was actually wanted — "go back and see previous actions" — was already sitting one
   * click away in the tab strip above. Wiring Back to that instead makes the button do something
   * real without taking on status reversal. */
  onGoBack?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [etplPending, startEtplTransition] = useTransition();
  const options = nextStatusOptions(wioaCase.status);
  // Partner's dropdown picks a target explicitly; the coordinator continue-flow's target is
  // always the one real forward status (nextEligibilityStatusOptions never returns more than
  // one, plus the always-available CLOSED_INELIGIBLE escape hatch — same fact
  // FundingPipelineCard's own `nextStatus` already relies on).
  const forward = options.find((s) => s !== 'CLOSED_INELIGIBLE');
  const [nextStatus, setNextStatus] = useState<WioaEligibilityStatus | ''>('');
  const targetStatus = isCoordinator ? forward : nextStatus || undefined;
  const [scheduledAt, setScheduledAt] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [orientationOutcome, setOrientationOutcome] = useState('');
  const [calJobsAccountId, setCalJobsAccountId] = useState('');
  const [eligNotes, setEligNotes] = useState('');
  const [closureReason, setClosureReason] = useState('');
  // Coordinator-only — the inline "Mark ineligible" confirm step.
  const [confirmOpen, setConfirmOpen] = useState(false);

  const appointmentType = targetStatus ? APPOINTMENT_STATUS_TYPE[targetStatus] : undefined;
  const blockReason = targetStatus
    ? getEligibilityBlockReason(wioaCase.documents, targetStatus, {
        orientationOutcome,
        calJobsAccountId,
      })
    : null;
  // CLOSED_INELIGIBLE's "reason required" rule isn't one of getEligibilityBlockReason's forward-
  // progress gates (it's a different kind of validation — a required note on a transition that
  // always stays reachable, not a prerequisite that blocks it) so it's checked locally instead.
  const closureBlocked = nextStatus === 'CLOSED_INELIGIBLE' && !closureReason.trim();

  // Without this, a status that advanced since this panel was last cancelled leaves the dropdown
  // holding a now-unreachable value and a stale error (docs/plans/coordinator-status-gating-kickoff.md).
  function resetForm() {
    setNextStatus('');
    setScheduledAt('');
    setNotes('');
    setError('');
    setOrientationOutcome('');
    setCalJobsAccountId('');
    setEligNotes('');
    setClosureReason('');
    setConfirmOpen(false);
  }

  function callAdvance(
    target: WioaEligibilityStatus,
    extraFields?: {
      orientationOutcome?: string;
      calJobsAccountId?: string;
      eligibilityDeterminationNotes?: string;
      closureReason?: string;
    },
    appointment?: { type: AppointmentType; scheduledAt: string; notes?: string },
  ) {
    setError('');
    startTransition(async () => {
      const result = await advanceWioaEligibilityStatus(
        wioaCase.id,
        target,
        appointment,
        extraFields,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(target === 'CLOSED_INELIGIBLE' ? 'Case closed' : 'Case status updated');
      resetForm();
      router.refresh();
    });
  }

  function advance() {
    if (!targetStatus) return;
    callAdvance(
      targetStatus,
      {
        orientationOutcome:
          targetStatus === 'ORIENTATION_COMPLETED' ? orientationOutcome : undefined,
        calJobsAccountId: targetStatus === 'CALJOBS_COMPLETED' ? calJobsAccountId : undefined,
        eligibilityDeterminationNotes: targetStatus === 'WIOA_ELIGIBLE' ? eligNotes : undefined,
        closureReason: targetStatus === 'CLOSED_INELIGIBLE' ? closureReason : undefined,
      },
      appointmentType && scheduledAt
        ? { type: appointmentType, scheduledAt, notes: notes || undefined }
        : undefined,
    );
  }

  /** Coordinator-only "Mark ineligible" secondary action — always CLOSED_INELIGIBLE regardless
   * of `forward`, behind the inline confirm (`confirmOpen`) rather than the dropdown's second
   * option. */
  function confirmClose() {
    if (!closureReason.trim()) return;
    callAdvance('CLOSED_INELIGIBLE', { closureReason });
  }

  /** Q9c (docs/plans/wioa-spec-alignment-kickoff.md #9) — folded into this same card rather than
   * a standalone control, so it only ever appears while the case is actively progressing toward
   * an eligibility determination (the same window this whole card is shown in) — once the case
   * reaches WIOA_ELIGIBLE/CLOSED_INELIGIBLE the real-world declaration has either already happened
   * (implied by reaching eligibility) or the case closed without it, so a floating button with no
   * stage awareness stayed visible and meaningless past that point. */
  const etplBlock = wioaCase.etplInterestDeclaredAt ? (
    <p className="path-current" style={{ marginBottom: 10 }}>
      ETPL interest declared {formatDate(wioaCase.etplInterestDeclaredAt)}.
    </p>
  ) : (
    <div className="etpl-row">
      <span className="etpl-k">ETPL interest</span>
      <span className="etpl-v">Not declared</span>
      <Button
        size="sm"
        variant="outline"
        disabled={etplPending}
        onClick={() =>
          startEtplTransition(async () => {
            const result = await markWioaEtplInterestDeclared(wioaCase.id);
            if (!result.ok) {
              showActionError(result.error);
              return;
            }
            toast.success('ETPL interest declared');
            router.refresh();
          })
        }
      >
        Mark declared
      </Button>
    </div>
  );

  if (isCoordinator) {
    return (
      <div className="elig-current-v2">
        <div className="ecv2-body">
          <WhoActsBand wioaCase={wioaCase} />
          <OutreachEmailRow wioaCase={wioaCase} />

          {etplBlock}

          {appointmentType && (
            <AppointmentFields
              type={appointmentType}
              board={wioaCase.boardName}
              scheduledAt={scheduledAt}
              setScheduledAt={setScheduledAt}
              notes={notes}
              setNotes={setNotes}
            />
          )}

          {forward === 'ORIENTATION_COMPLETED' && (
            <Field label="Orientation outcome" htmlFor="orientationOutcome">
              <Select value={orientationOutcome} onValueChange={setOrientationOutcome}>
                <SelectTrigger id="orientationOutcome" className="w-64">
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  {ORIENTATION_OUTCOME_OPTIONS.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {forward === 'ORIENTATION_COMPLETED' && orientationOutcome === 'Rescheduled' && (
            <RescheduleOrientationField
              wioaCaseId={wioaCase.id}
              idPrefix="pc"
              onSaved={() => setOrientationOutcome('')}
            />
          )}

          {forward === 'CALJOBS_COMPLETED' && (
            <Field label="CalJOBS account ID" htmlFor="calJobsAccountId" className="w-64">
              <Input
                id="calJobsAccountId"
                value={calJobsAccountId}
                onChange={(e) => setCalJobsAccountId(e.target.value)}
                placeholder="e.g. CJ-204811"
              />
            </Field>
          )}

          {forward === 'WIOA_ELIGIBLE' && (
            <Field label="Eligibility determination notes (optional)" htmlFor="eligNotes">
              <Textarea
                id="eligNotes"
                value={eligNotes}
                onChange={(e) => setEligNotes(e.target.value)}
                rows={2}
              />
            </Field>
          )}

          {error && (
            <p className="text-sm" style={{ color: 'var(--ink-error, #b91c1c)' }}>
              {error}
            </p>
          )}
          {!error && blockReason && (
            <div className="ecv2-block">
              <span>⚠</span>
              <span>
                {blockReason}
                {/\bdocuments?\b/i.test(blockReason) && (
                  <>
                    {' '}
                    <a href="#funding-documents" className="field-error-link">
                      Review documents →
                    </a>
                  </>
                )}
              </span>
            </div>
          )}
        </div>

        <div className="ecv2-footer">
          {/* Read-only: jumps the phase-tab selection back one phase, same as clicking that phase's
              tab above — it does not change the case's actual status. Real status reversal (undoing
              a transition) still isn't supported — WioaStatusHistory is append-only and
              advanceWioaEligibilityStatus only moves forward or to CLOSED_INELIGIBLE — that remains
              its own, unbuilt product decision, not this button's job (see the kickoff plan). */}
          <Button
            size="sm"
            variant="outline"
            disabled={!canGoBack}
            onClick={onGoBack}
            title={
              canGoBack
                ? "Review the previous phase's steps (read-only — doesn't change this case)."
                : 'Already at the first phase.'
            }
          >
            Back
          </Button>
          {/* Shows a short label when blocked, not the full `blockReason` sentence again — that
              full text already renders once, in the red `.ecv2-block` box above (with the "Review
              documents →" link). Found 2026-12-01: this strip used to repeat the exact same
              sentence verbatim right below it, so the same warning appeared twice on screen. */}
          <div className={`ecv2-gate${blockReason ? '' : ' ok'}`}>
            {blockReason ? 'Action needed — see above' : '✓ Ready to continue'}
          </div>
          <div className="ecv2-acts">
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => setConfirmOpen((v) => !v)}
            >
              Mark ineligible
            </Button>
            <Button size="sm" disabled={!forward || !!blockReason || pending} onClick={advance}>
              {pending ? 'Saving…' : 'Continue'}
            </Button>
          </div>
        </div>

        {confirmOpen && (
          <div className="ecv2-confirm">
            <div style={{ flex: 1, minWidth: 220 }}>
              <span>
                Close this case and record it as not WIOA eligible. A reason is required and is
                saved to the Activity log.
              </span>
              <Textarea
                className="field-textarea"
                rows={2}
                placeholder="Reason for closing…"
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
              <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(false)}>
                Never mind
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={!closureReason.trim() || pending}
                onClick={confirmClose}
              >
                Confirm — close case
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="elig-current">
      <div className="elig-kicker">You are here</div>
      <h3 className="elig-current-h">{WIOA_STATUS_LABEL[wioaCase.status]}</h3>
      <p className="elig-current-sub">{WIOA_ELIGIBILITY_STATUS_STAFF_NEXT_STEP[wioaCase.status]}</p>

      {etplBlock}

      {options.length > 0 && (
        <div className="flex flex-col gap-3">
          <Field
            label="New status"
            htmlFor="nextStatus"
            error={
              error ? (
                <>
                  {error}
                  {/\bdocuments?\b/i.test(error) && (
                    <>
                      {' '}
                      <a href="#funding-documents" className="field-error-link">
                        Review documents →
                      </a>
                    </>
                  )}
                </>
              ) : undefined
            }
          >
            <Select
              value={nextStatus}
              onValueChange={(v) => {
                setError('');
                setNextStatus(v as WioaEligibilityStatus);
              }}
            >
              {/* A fixed width, not `w-full` + a cap — this file's other SelectTriggers all use
                  `w-full` because they sit in narrower funding-card forms where that's the right
                  width; `.elig-current` is the full left-column width, and `w-full max-w-xs`
                  still rendered edge-to-edge in practice (2026-11-30 feedback) since the
                  `Field` wrapper is a column flex container with default stretch — a concrete
                  width sidesteps that instead of relying on max-width to win against it. */}
              <SelectTrigger id="nextStatus" className="w-64">
                <SelectValue placeholder="Select next status" />
              </SelectTrigger>
              <SelectContent>
                {options.map((s) => {
                  const reason = getEligibilityBlockReason(wioaCase.documents, s, {
                    orientationOutcome,
                    calJobsAccountId,
                  });
                  return (
                    <SelectItem key={s} value={s} disabled={!!reason}>
                      {WIOA_STATUS_LABEL[s]}
                      {reason ? ` — ${reason}` : ''}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </Field>
          {blockReason && (
            <p className="text-sm" style={{ color: 'var(--ink-error, #b91c1c)' }}>
              {blockReason}{' '}
              <a href="#funding-documents" className="field-error-link">
                Review documents →
              </a>
            </p>
          )}

          {appointmentType && (
            <div className="flex gap-4 items-start flex-wrap">
              <Field label="Appointment date/time" htmlFor="scheduledAt" className="w-64 flex-none">
                <DateTimeField
                  id="scheduledAt"
                  name="datetime"
                  value={scheduledAt}
                  onChange={setScheduledAt}
                />
              </Field>
              <Field label="Notes (optional)" htmlFor="apptNotes" className="flex-1 min-w-[200px]">
                <Textarea
                  id="apptNotes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                />
              </Field>
            </div>
          )}

          {nextStatus === 'ORIENTATION_COMPLETED' && (
            <Field label="Orientation outcome" htmlFor="orientationOutcomePartner">
              <Select value={orientationOutcome} onValueChange={setOrientationOutcome}>
                <SelectTrigger id="orientationOutcomePartner" className="w-64">
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  {ORIENTATION_OUTCOME_OPTIONS.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {nextStatus === 'ORIENTATION_COMPLETED' && orientationOutcome === 'Rescheduled' && (
            <RescheduleOrientationField
              wioaCaseId={wioaCase.id}
              idPrefix="partner"
              onSaved={() => setOrientationOutcome('')}
            />
          )}

          {nextStatus === 'CALJOBS_COMPLETED' && (
            <Field label="CalJOBS account ID" htmlFor="calJobsAccountIdPartner">
              <Input
                id="calJobsAccountIdPartner"
                value={calJobsAccountId}
                onChange={(e) => setCalJobsAccountId(e.target.value)}
                placeholder="e.g. CJ-204811"
              />
            </Field>
          )}

          {nextStatus === 'WIOA_ELIGIBLE' && (
            <Field label="Eligibility determination notes (optional)" htmlFor="eligNotesPartner">
              <Textarea
                id="eligNotesPartner"
                value={eligNotes}
                onChange={(e) => setEligNotes(e.target.value)}
                rows={2}
              />
            </Field>
          )}

          {nextStatus === 'CLOSED_INELIGIBLE' && (
            <Field label="Reason for closing" htmlFor="closureReasonPartner">
              <Textarea
                id="closureReasonPartner"
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
                rows={2}
                placeholder="Required — saved to the status history."
              />
            </Field>
          )}

          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!nextStatus || !!blockReason || closureBlocked || pending}
              onClick={advance}
              className="w-fit"
            >
              {pending ? 'Saving…' : 'Save status'}
            </Button>
            <Button size="sm" variant="ghost" onClick={resetForm} className="w-fit">
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
