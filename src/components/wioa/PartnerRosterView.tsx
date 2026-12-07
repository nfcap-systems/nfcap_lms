'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { showActionError } from '@/lib/toast';
import {
  Badge,
  DataTableCard,
  DataTableCardHeader,
  DataTableFilters,
  Dialog,
  RowActionsMenu,
  StateCard,
  Textarea,
} from '@/components/ui';
import { DropdownMenuItem } from '@/components/admin-ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { Icon } from '@/components/icons';
import type { WioaCaseSummary, WioaDocumentReadiness, WioaFollowUpItem } from '@/lib/data/wioa';
import { PARTNER_ELIGIBILITY_STATUS_LABEL, type WioaUiPhase } from '@/lib/wioa/status';
import type { WioaFollowUpReasonCode } from '@/lib/wioa/follow-up';
import type { WioaEligibilityStatus } from '@/generated/prisma/enums';
import { addWioaCaseNote, sendWioaCaseReminder } from '@/lib/actions/wioa';

/** Plain-language replacement for `WIOA_UI_PHASES`/`WioaUiPhase` display text, Partner-only.
 * docs/MOCKUP-INDEX.md:635-638 reads the "no WIOA jargon for Partner" rule strictly — raw phase
 * names ("Workforce Board Matched", "Eligibility Under Review") don't ship here, only this map's
 * text. The underlying `WioaUiPhase` keys are unchanged so this stays a display-only layer.
 * First-pass copy — flagged to the user as adjustable, not locked. */
const PARTNER_PHASE_LABEL: Record<WioaUiPhase, string> = {
  Registration: 'Just signed up',
  Matching: 'Matching in progress',
  Contact: 'Reached out, waiting to hear back',
  'Eligibility Process': 'Confirming eligibility',
  'Eligibility Review': 'Documents under review',
  Closed: 'Case closed',
};

/** Plain-language replacement for `WioaFollowUpItem.reason`, Partner-only — drops ETPL/funding
 * references the raw reason text carries (R4, docs/MOCKUP-INDEX.md:805: no funding amounts for
 * Partner Staff). `reasonCode` itself (used for sorting/grouping) is untouched. First-pass copy,
 * same caveat as the phase labels above. */
const PARTNER_FOLLOWUP_REASON_LABEL: Record<WioaFollowUpReasonCode, string> = {
  UPLOAD_CAP_REACHED: "Can't upload more documents — needs your help",
  DOCUMENT_REJECTED: 'A document was rejected — needs resubmission',
  NO_RESPONSE: 'No response in a few business days',
  DOCUMENTS_PENDING: 'Documents still pending',
  ELIGIBLE_NO_FUNDING: "Eligible — hasn't picked a course yet",
  APPOINTMENT_UPCOMING: 'Upcoming appointment',
};

/** A trainee's real position in the single apprenticeship pathway (docs/product/PRODUCT_CONTEXT.md
 * Section 5 — "exactly one pathway in this prototype"), computed from real Enrollment rows the
 * same way src/lib/data/pathway.ts does, not fabricated per-row. */
export type PartnerRosterRow = WioaCaseSummary & {
  enrolledCount: number;
  totalCourseCount: number;
  cohortName: string | null;
};

type DocumentFilter = 'all' | 'missing' | 'on_track';

/** Item 1 (docs/plans/partner-visibility-gaps-kickoff.md) — closed cases read as muted/neutral
 * rather than the in-progress accent, so a case that no longer needs follow-up doesn't compete
 * visually with ones that do. */
function statusTone(status: WioaEligibilityStatus): 'success' | 'neutral' | 'pending' {
  if (status === 'WIOA_ELIGIBLE') return 'success';
  if (status === 'CLOSED_INELIGIBLE') return 'neutral';
  return 'pending';
}

function formatAppointmentDate(value: Date | string): string {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** EMAIL communications store their full HTML body (e.g. sendWioaCaseReminder's `<p>...</p>`
 * reminder text in src/lib/actions/wioa.ts) — strip tags before showing a plain-text snippet. */
function stripHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatFollowUp(followUp: WioaCaseSummary['lastFollowUp']): string {
  if (!followUp) return 'No note yet';
  const date = new Date(followUp.sentAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const body = followUp.body ? stripHtml(followUp.body) : '';
  const snippet = body ? ` — "${body.slice(0, 60)}${body.length > 60 ? '…' : ''}"` : '';
  return `${date}${snippet}`;
}

function toCsv(rows: PartnerRosterRow[]): string {
  const header = [
    'Trainee',
    'Email',
    'Pathway',
    'Cohort',
    'Progress',
    'Missing documents',
    'Last follow-up',
  ];
  const csvRows = rows.map((r) => [
    r.learnerName,
    r.learnerEmail,
    r.courseTitle ?? '',
    r.cohortName ?? '',
    `${r.enrolledCount} of ${r.totalCourseCount} enrolled`,
    String(r.missingDocumentCount),
    formatFollowUp(r.lastFollowUp),
  ]);
  return [header, ...csvRows]
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function PartnerRosterView({
  rows,
  followUpQueue,
  phaseCounts,
  documentReadiness,
}: {
  rows: PartnerRosterRow[];
  /** Already sorted by urgency (`src/lib/data/wioa.ts`'s `getWioaReportingSummary`) — don't
   * re-sort here. */
  followUpQueue: WioaFollowUpItem[];
  phaseCounts: Record<WioaUiPhase, number>;
  documentReadiness: WioaDocumentReadiness;
}) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [docFilter, setDocFilter] = useState<DocumentFilter>('all');
  // Item 5: Cohort and Status are the two filters that are both already real columns on the case
  // and useful at Partner's own (pre-scoped-to-them) scale — see the plan's "not all 7 are worth
  // building" reasoning for why city/county/board/case-manager/training-program are skipped.
  const [cohortFilter, setCohortFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<WioaEligibilityStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [noteFor, setNoteFor] = useState<PartnerRosterRow | null>(null);
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);

  const cohortOptions = useMemo(
    () => [...new Set(rows.map((r) => r.cohortName).filter((c): c is string => !!c))].sort(),
    [rows],
  );
  const statusOptions = useMemo(
    () => [...new Set(rows.map((r) => r.status))],
    [rows],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (docFilter === 'missing' && r.missingDocumentCount === 0) return false;
      if (docFilter === 'on_track' && r.missingDocumentCount > 0) return false;
      if (cohortFilter !== 'all' && r.cohortName !== cohortFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (
        q &&
        !r.learnerName.toLowerCase().includes(q) &&
        !(r.courseTitle?.toLowerCase().includes(q) ?? false)
      )
        return false;
      return true;
    });
  }, [rows, docFilter, cohortFilter, statusFilter, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / 10));
  const pageRows = filtered.slice((page - 1) * 10, page * 10);

  function exportCsv() {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-cases-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function sendReminder(row: PartnerRosterRow) {
    setSendingReminderId(row.id);
    sendWioaCaseReminder(row.id)
      .then((result) => (result.ok ? router.refresh() : showActionError(result.error)))
      .finally(() => setSendingReminderId(null));
  }

  const kpis = useMemo(() => {
    return {
      assigned: rows.length,
      missingDocuments: rows.reduce((sum, r) => sum + r.missingDocumentCount, 0),
      onTrack: rows.filter((r) => r.missingDocumentCount === 0).length,
    };
  }, [rows]);
  // D-7: the most urgent item (if any) drives the "needs attention now" flag — followUpQueue is
  // already sorted by urgency, so index 0 is it.
  const mostUrgent = followUpQueue[0] ?? null;

  if (rows.length === 0) {
    return (
      <StateCard
        icon={<Icon name="briefcase" className="h-5 w-5" />}
        title="No WIOA cases yet"
        description="Cases open automatically when a learner sends outreach from the Funding page."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16 }}>
        <div className="mcard">
          <div className="ic">
            <Icon name="users" className="h-4 w-4" />
          </div>
          <span className="l">Assigned trainees</span>
          <span className="n">{kpis.assigned}</span>
        </div>
        <div className="mcard">
          <div
            className="ic"
            style={{ background: 'var(--status-problem-bg)', color: 'var(--status-problem)' }}
          >
            <Icon name="file-text" className="h-4 w-4" />
          </div>
          <span className="l">Missing documents</span>
          <span className="n">{kpis.missingDocuments}</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="check" className="h-4 w-4" />
          </div>
          <span className="l">On track</span>
          <span className="n">{kpis.onTrack}</span>
        </div>
        <div className="mcard">
          <div
            className="ic"
            style={
              mostUrgent
                ? { background: 'var(--status-problem-bg)', color: 'var(--status-problem)' }
                : undefined
            }
          >
            <Icon name="clock" className="h-4 w-4" />
          </div>
          <span className="l">Needs follow-up now</span>
          <span className="n">{followUpQueue.length}</span>
        </div>
      </div>

      {(followUpQueue.length > 0 || documentReadiness.total > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="panel" style={{ padding: '14px 18px' }}>
            <div className="ov-h">Follow-up queue — most urgent first</div>
            {followUpQueue.length === 0 ? (
              <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 6 }}>
                Nobody needs follow-up right now.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                {followUpQueue.slice(0, 5).map((item) => {
                  // Item 2: the queue item itself carries no date — look it up from the matching
                  // roster row, which already has `nextAppointment` (WioaCaseSummary).
                  const nextAppointment =
                    item.reasonCode === 'APPOINTMENT_UPCOMING'
                      ? rows.find((r) => r.id === item.caseId)?.nextAppointment
                      : null;
                  return (
                    <Link
                      key={item.caseId}
                      href={`/partner/${item.caseId}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        fontSize: 12.5,
                        color: 'inherit',
                        textDecoration: 'none',
                      }}
                    >
                      <span style={{ fontWeight: 500 }}>{item.learnerName}</span>
                      <span style={{ color: 'var(--ink-muted)', textAlign: 'right' }}>
                        {PARTNER_FOLLOWUP_REASON_LABEL[item.reasonCode]}
                        {nextAppointment
                          ? ` — ${formatAppointmentDate(nextAppointment.scheduledAt)}`
                          : ''}
                      </span>
                    </Link>
                  );
                })}
                {followUpQueue.length > 5 && (
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    +{followUpQueue.length - 5} more
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="panel" style={{ padding: '14px 18px' }}>
            <div className="ov-h">Document readiness</div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: 8,
                marginTop: 8,
                fontSize: 12.5,
              }}
            >
              <span>Accepted: {documentReadiness.accepted}</span>
              <span>Missing: {documentReadiness.missing}</span>
              <span>Under review: {documentReadiness.underReview}</span>
              <span>Rejected: {documentReadiness.rejected}</span>
            </div>
            <div className="ov-h" style={{ marginTop: 14 }}>
              Pipeline
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                marginTop: 8,
              }}
            >
              {Object.entries(phaseCounts)
                .filter(([, count]) => count > 0)
                .map(([phase, count]) => (
                  <Badge key={phase} tone="neutral">
                    {PARTNER_PHASE_LABEL[phase as WioaUiPhase]}: {count}
                  </Badge>
                ))}
            </div>
          </div>
        </div>
      )}

      <DataTableCard>
        <DataTableCardHeader
          title="My cases"
          description="Only trainees assigned to you — not every case in the system."
          actions={
            <>
              <div className="dtsearch">
                <Icon name="search" className="h-3.5 w-3.5" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search trainees..."
                  aria-label="Search trainees"
                />
              </div>
              <button type="button" className="dtbtn" onClick={exportCsv}>
                <Icon name="upload" className="h-3.5 w-3.5" />
                Export
              </button>
            </>
          }
        />

        <DataTableFilters>
          <div className="dt-filter-group">
            <div className="dt-filter">
              <span className="lbl">Documents:</span>
              <Select
                value={docFilter}
                onValueChange={(v) => {
                  setDocFilter(v as DocumentFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by documents">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="missing">Missing</SelectItem>
                  <SelectItem value="on_track">On track</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="dt-filter">
              <span className="lbl">Status:</span>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v as WioaEligibilityStatus | 'all');
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {statusOptions.map((s) => (
                    <SelectItem key={s} value={s}>
                      {PARTNER_ELIGIBILITY_STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {cohortOptions.length > 0 && (
              <div className="dt-filter">
                <span className="lbl">Cohort:</span>
                <Select
                  value={cohortFilter}
                  onValueChange={(v) => {
                    setCohortFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Filter by cohort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    {cohortOptions.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </DataTableFilters>

        <table className="data-table">
          <thead>
            <tr>
              <th>Trainee</th>
              <th>Pathway / cohort</th>
              <th>Status</th>
              <th>Progress</th>
              <th>Missing documents</th>
              <th>Last follow-up</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => {
              return (
                <tr key={r.id}>
                  <td>
                    <Link href={`/partner/${r.id}`} className="rowname">
                      <div className="av-wrap">
                        <div className="av">{initials(r.learnerName)}</div>
                      </div>
                      <div>
                        <div>{r.learnerName}</div>
                        <div className="meta">{r.learnerEmail}</div>
                      </div>
                    </Link>
                  </td>
                  <td>
                    <div className="rowpathway">
                      {r.courseTitle}
                      <div className="sub">{r.cohortName ?? 'No cohort'}</div>
                    </div>
                  </td>
                  <td>
                    <Badge tone={statusTone(r.status)}>
                      {PARTNER_ELIGIBILITY_STATUS_LABEL[r.status]}
                    </Badge>
                  </td>
                  <td>
                    {r.enrolledCount} of {r.totalCourseCount} enrolled
                  </td>
                  <td>
                    {r.missingDocumentCount > 0 ? (
                      <Badge tone="danger">
                        {r.missingDocumentCount} document{r.missingDocumentCount === 1 ? '' : 's'}{' '}
                        missing
                      </Badge>
                    ) : (
                      <Badge tone="success">All submitted</Badge>
                    )}
                  </td>
                  <td
                    style={{
                      maxWidth: 260,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={formatFollowUp(r.lastFollowUp)}
                  >
                    {formatFollowUp(r.lastFollowUp)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <RowActionsMenu label={`Actions for ${r.learnerName}`}>
                      <DropdownMenuItem onSelect={() => router.push(`/partner/${r.id}`)}>
                        <Icon name="chevron-right" className="h-4 w-4" />
                        View
                      </DropdownMenuItem>
                      {r.missingDocumentCount > 0 && (
                        <DropdownMenuItem
                          onSelect={() => sendReminder(r)}
                          disabled={sendingReminderId === r.id}
                        >
                          <Icon name="mail" className="h-4 w-4" />
                          {sendingReminderId === r.id ? 'Sending…' : 'Send reminder'}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setNoteFor(r)}>
                        <Icon name="message-circle" className="h-4 w-4" />
                        Add note
                      </DropdownMenuItem>
                    </RowActionsMenu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {filtered.length === 0 ? (
          <div
            style={{
              padding: '40px 20px',
              textAlign: 'center',
              fontSize: 13.5,
              color: 'var(--ink-muted)',
            }}
          >
            No trainees match this search.
          </div>
        ) : (
          <div className="dt-footer">
            <span>
              Showing {pageRows.length} of {filtered.length}
            </span>
            <span>
              Page {page} of {pageCount}
            </span>
          </div>
        )}
      </DataTableCard>

      {pageCount > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
          <button
            type="button"
            className="dtbtn"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            Previous
          </button>
          <button
            type="button"
            className="dtbtn"
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            disabled={page === pageCount}
          >
            Next
          </button>
        </div>
      )}

      <AddNoteDialog row={noteFor} onClose={() => setNoteFor(null)} />
    </div>
  );
}

function AddNoteDialog({ row, onClose }: { row: PartnerRosterRow | null; onClose: () => void }) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!row || !body.trim()) return;
    setSaving(true);
    const result = await addWioaCaseNote(row.id, body.trim());
    setSaving(false);
    if (result.ok) {
      setBody('');
      onClose();
      router.refresh();
    } else {
      showActionError(result.error);
    }
  }

  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      title={row ? `Add a note — ${row.learnerName}` : undefined}
      description="Internal follow-up note, not sent to the trainee."
      footer={
        <>
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={saving || !body.trim()}
            onClick={save}
          >
            {saving ? 'Saving…' : 'Save note'}
          </button>
        </>
      }
    >
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="e.g. Left a voicemail, will follow up Friday"
        style={{ minHeight: 90 }}
      />
    </Dialog>
  );
}
