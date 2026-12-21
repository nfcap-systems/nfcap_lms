'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { showActionError } from '@/lib/toast';
import {
  Badge,
  Button,
  DataTable,
  DataTableCard,
  DataTableCardHeader,
  DataTableFilters,
  Dialog,
  Field,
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
import type { StatusTone } from '@/components/ui/Badge';
import { Badge as StaffBadge } from '@/components/admin-ui/badge';
import { Icon } from '@/components/icons';
import type { WioaCaseSummary } from '@/lib/data/wioa';
import type { LearnerRecord } from '@/lib/data/learners';
import {
  WIOA_STATUS_LABEL,
  WIOA_STATUS_PHASE,
  WIOA_UI_PHASES,
  type WioaUiPhase,
} from '@/lib/wioa/status';
import {
  addWioaCaseNote,
  assignWioaCasePartnerStaff,
  sendWioaCaseReminder,
} from '@/lib/actions/wioa';
import { downloadCsvFile } from '@/lib/download';

type PhaseFilter = 'all' | WioaUiPhase;

const PHASE_TONE: Record<WioaUiPhase, StatusTone> = {
  Registration: 'neutral',
  Matching: 'neutral',
  Contact: 'pending',
  'Eligibility Process': 'pending',
  'Eligibility Review': 'pending',
  Closed: 'danger',
};

const PHASE_VARIANT: Record<StatusTone, 'success' | 'warning' | 'destructive' | 'secondary'> = {
  success: 'success',
  pending: 'warning',
  restricted: 'destructive',
  danger: 'destructive',
  info: 'secondary',
  neutral: 'secondary',
};

const APPOINTMENT_TYPE_LABEL: Record<string, string> = {
  ORIENTATION: 'Orientation',
  INTAKE: 'Intake',
  FOLLOWUP: 'Follow-up',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function daysInStatus(lastStatusChangeAt: Date): number {
  return Math.max(
    0,
    Math.floor((Date.now() - new Date(lastStatusChangeAt).getTime()) / 86_400_000),
  );
}

const STALL_THRESHOLD_DAYS = 14;
function isStalled(c: WioaCaseSummary): boolean {
  return daysInStatus(c.lastStatusChangeAt) >= STALL_THRESHOLD_DAYS;
}

function formatAppointment(appt: WioaCaseSummary['nextAppointment']): string {
  if (!appt) return '—';
  const date = new Date(appt.scheduledAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${date} · ${APPOINTMENT_TYPE_LABEL[appt.type] ?? appt.type}`;
}

function toCsv(cases: WioaCaseSummary[]): string {
  const header = [
    'Learner',
    'Course',
    'Workforce board',
    'Phase',
    'Status',
    'Time in status (days)',
    'Next appointment',
  ];
  const rows = cases.map((c) => [
    c.learnerName,
    c.courseTitle ?? '',
    c.boardName ?? '',
    WIOA_STATUS_PHASE[c.status],
    WIOA_STATUS_LABEL[c.status],
    String(daysInStatus(c.lastStatusChangeAt)),
    formatAppointment(c.nextAppointment),
  ]);
  return [header, ...rows]
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function WioaCaseListView({
  cases,
  basePath,
  partnerStaffRoster,
}: {
  cases: WioaCaseSummary[];
  /** '/coordinator' or '/partner' — case detail links and assignment revalidation target. */
  basePath: '/coordinator' | '/partner';
  /** Only passed on the Coordinator dashboard — presence of this prop is what turns on the
   * assignment dropdown (Partner Staff never assigns, only views their own assignment). */
  partnerStaffRoster?: LearnerRecord[];
}) {
  const router = useRouter();
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>('all');
  const [boardFilter, setBoardFilter] = useState<string>('all');
  const [stalledOnly, setStalledOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [view, setView] = useState<'list' | 'grid'>('list');
  // One shared note dialog for the whole table, not one per row — a <dialog> can't legally sit
  // between <tr> rows inside <tbody> (invalid HTML; browsers foster-parent it out of the table,
  // which would cause a hydration mismatch), so the target case is tracked here instead.
  const [noteTarget, setNoteTarget] = useState<{ caseId: string; learnerName: string } | null>(
    null,
  );
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  function closeNoteDialog() {
    setNoteTarget(null);
    setNoteBody('');
  }

  async function saveNote() {
    if (!noteTarget || !noteBody.trim()) return;
    setSavingNote(true);
    const result = await addWioaCaseNote(noteTarget.caseId, noteBody);
    if (result.ok) {
      toast.success('Note added');
      closeNoteDialog();
      router.refresh();
    } else {
      showActionError(result.error);
    }
    setSavingNote(false);
  }

  const boards = useMemo(
    () => Array.from(new Set(cases.map((c) => c.boardName).filter((b): b is string => !!b))).sort(),
    [cases],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (phaseFilter !== 'all' && WIOA_STATUS_PHASE[c.status] !== phaseFilter) return false;
      if (boardFilter !== 'all' && c.boardName !== boardFilter) return false;
      if (stalledOnly && !isStalled(c)) return false;
      if (
        q &&
        !c.learnerName.toLowerCase().includes(q) &&
        !(c.courseTitle?.toLowerCase().includes(q) ?? false)
      )
        return false;
      return true;
    });
  }, [cases, phaseFilter, boardFilter, stalledOnly, search]);

  const [now] = useState(() => Date.now());
  const kpis = useMemo(
    () => ({
      total: cases.length,
      stalled: cases.filter(isStalled).length,
      appointmentsThisWeek: cases.filter(
        (c) =>
          c.nextAppointment &&
          new Date(c.nextAppointment.scheduledAt).getTime() - now < 7 * 86_400_000,
      ).length,
      fundingRequest: cases.filter((c) => c.fundingRequests.length > 0).length,
    }),
    [cases, now],
  );

  function exportCsv() {
    downloadCsvFile(`wioa-cases-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(filtered));
  }

  if (cases.length === 0) {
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
            <Icon name="briefcase" className="h-4 w-4" />
          </div>
          <span className="l">Total cases</span>
          <span className="n">{kpis.total}</span>
        </div>
        {basePath === '/coordinator' ? (
          <Link href="/coordinator/stalled" className="mcard" style={{ cursor: 'pointer' }}>
            <div
              className="ic"
              style={{ background: 'var(--status-problem-bg)', color: 'var(--status-problem)' }}
            >
              <Icon name="alert-circle" className="h-4 w-4" />
            </div>
            <span className="l">Stalled (14+ days)</span>
            <span className="n">{kpis.stalled}</span>
          </Link>
        ) : (
          <div className="mcard">
            <div
              className="ic"
              style={{ background: 'var(--status-problem-bg)', color: 'var(--status-problem)' }}
            >
              <Icon name="alert-circle" className="h-4 w-4" />
            </div>
            <span className="l">Stalled (14+ days)</span>
            <span className="n">{kpis.stalled}</span>
          </div>
        )}
        <div className="mcard">
          <div className="ic">
            <Icon name="clipboard" className="h-4 w-4" />
          </div>
          <span className="l">Appointments this week</span>
          <span className="n">{kpis.appointmentsThisWeek}</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="clock" className="h-4 w-4" />
          </div>
          <span className="l">In funding request</span>
          <span className="n">{kpis.fundingRequest}</span>
        </div>
      </div>

      <DataTableCard>
        <DataTableCardHeader
          title="All cases"
          description={`Every open and closed WIOA case${boards.length > 0 ? `, across all ${boards.length} workforce boards` : ''}.`}
          actions={
            <>
              <div className="dtsearch">
                <Icon name="search" className="h-3.5 w-3.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search cases..."
                  aria-label="Search cases"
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
              <span className="lbl">Phase:</span>
              <Select value={phaseFilter} onValueChange={(v) => setPhaseFilter(v as PhaseFilter)}>
                <SelectTrigger aria-label="Filter by phase">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {[...WIOA_UI_PHASES, 'Closed' as const].map((phase) => (
                    <SelectItem key={phase} value={phase}>
                      {phase}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {boards.length > 0 && (
              <div className="dt-filter">
                <span className="lbl">Workforce board:</span>
                <Select value={boardFilter} onValueChange={(v) => setBoardFilter(v)}>
                  <SelectTrigger aria-label="Filter by workforce board">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    {boards.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <button
            type="button"
            className={stalledOnly ? 'dt-filter toggle-on' : 'dt-filter'}
            onClick={() => {
              setStalledOnly((v) => !v);
              setPage(1);
            }}
          >
            <Icon name="alert-circle" className="h-3 w-3" />
            Stalled only
          </button>
          {/* Grid view isn't built — List stays the only working mode. */}
          <div className="viewtoggle">
            <button
              type="button"
              className={view === 'list' ? 'on' : undefined}
              aria-label="List view"
              aria-pressed={view === 'list'}
              onClick={() => setView('list')}
            >
              <Icon name="list" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className={view === 'grid' ? 'on' : undefined}
              aria-label="Grid view"
              aria-pressed={view === 'grid'}
              onClick={() => setView('grid')}
            >
              <Icon name="grid" className="h-3.5 w-3.5" />
            </button>
          </div>
        </DataTableFilters>

        {view === 'grid' ? (
          filtered.length === 0 ? (
            <div
              style={{
                padding: '40px 20px',
                textAlign: 'center',
                fontSize: 13.5,
                color: 'var(--ink-muted)',
              }}
            >
              No cases match this filter.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 16,
                padding: 16,
              }}
            >
              {filtered.map((c) => {
                const phase = WIOA_STATUS_PHASE[c.status];
                return (
                  <Link
                    key={c.id}
                    href={`${basePath}/${c.id}`}
                    className="panel"
                    style={{ textAlign: 'left', display: 'block' }}
                  >
                    <div className="rowname" style={{ marginBottom: 10 }}>
                      <div className="av-wrap">
                        <div className="av">{initials(c.learnerName)}</div>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14.5 }}>{c.learnerName}</div>
                        <div className="meta">{c.courseTitle}</div>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-muted)',
                        lineHeight: 1.6,
                        marginBottom: 8,
                      }}
                    >
                      {c.boardName ?? 'No workforce board matched'}
                      <br />
                      {WIOA_STATUS_LABEL[c.status]} · {daysInStatus(c.lastStatusChangeAt)} days
                      {isStalled(c) ? ' — stalled' : ''}
                    </div>
                    <Badge tone={PHASE_TONE[phase]}>{phase}</Badge>
                  </Link>
                );
              })}
            </div>
          )
        ) : (
          <DataTable
            rows={filtered}
            rowKey={(c) => c.id}
            selectable
            selected={selected}
            onSelectedChange={setSelected}
            page={page}
            onPageChange={setPage}
            empty="No cases match this filter."
            // Whole row navigates to the case; the checkbox cell and each interactive cell below
            // (which stop propagation) are excluded, matching "View case" in the actions menu.
            rowProps={(c) => ({
              className: 'clickable-row',
              onClick: (e) => {
                if ((e.target as HTMLElement).closest('.tcol-check')) return;
                router.push(`${basePath}/${c.id}`);
              },
            })}
            columns={[
              {
                header: 'Case',
                width: '22%',
                cell: (c) => (
                  <div onClick={(e) => e.stopPropagation()}>
                    <Link href={`${basePath}/${c.id}`} className="rowname">
                      <div className="av-wrap">
                        <div className="av">{initials(c.learnerName)}</div>
                      </div>
                      <div>
                        <div>{c.learnerName}</div>
                        <div className="meta">{c.courseTitle}</div>
                      </div>
                    </Link>
                  </div>
                ),
              },
              {
                header: 'Workforce board',
                cell: (c) => (
                  <div className="rowboard" title={c.boardName ?? undefined}>
                    {c.boardName ?? 'No workforce board matched'}
                  </div>
                ),
              },
              {
                header: 'Phase',
                width: 160,
                cell: (c) => {
                  const phase = WIOA_STATUS_PHASE[c.status];
                  // Staff-shell badge (rounded-md, bordered, text-xs) — the old pill was
                  // heavier than the rest of the staff UI.
                  return (
                    <StaffBadge variant={PHASE_VARIANT[PHASE_TONE[phase]]}>{phase}</StaffBadge>
                  );
                },
              },
              {
                header: 'Status',
                width: 190,
                cell: (c) => (
                  <StaffBadge
                    variant={
                      c.status === 'WIOA_ELIGIBLE'
                        ? 'success'
                        : PHASE_VARIANT[PHASE_TONE[WIOA_STATUS_PHASE[c.status]]]
                    }
                  >
                    {WIOA_STATUS_LABEL[c.status]}
                  </StaffBadge>
                ),
              },
              ...(partnerStaffRoster
                ? [
                    {
                      header: 'Assigned to',
                      width: 160,
                      cell: (c: WioaCaseSummary) => (
                        <AssignCell c={c} partnerStaffRoster={partnerStaffRoster} />
                      ),
                    },
                  ]
                : []),
              {
                header: 'Next appointment',
                width: 160,
                cell: (c) => formatAppointment(c.nextAppointment),
              },
              {
                header: 'Time in status',
                width: 160,
                cell: (c) =>
                  isStalled(c) ? (
                    <span className="stalled-tag">
                      <Icon name="alert-circle" className="h-3 w-3" />
                      {daysInStatus(c.lastStatusChangeAt)} days — stalled
                    </span>
                  ) : (
                    `${daysInStatus(c.lastStatusChangeAt)} days`
                  ),
              },
              {
                header: 'Actions',
                width: 80,
                align: 'right',
                cell: (c) => (
                  <ActionsCell
                    c={c}
                    basePath={basePath}
                    onAddNote={(caseId, learnerName) => setNoteTarget({ caseId, learnerName })}
                  />
                ),
              },
            ]}
          />
        )}
      </DataTableCard>

      <Dialog
        open={noteTarget !== null}
        onClose={closeNoteDialog}
        title={noteTarget ? `Add a note — ${noteTarget.learnerName}` : 'Add a note'}
        description="Internal only — never visible to the learner."
        footer={
          <>
            <Button variant="ghost" onClick={closeNoteDialog}>
              Cancel
            </Button>
            <Button onClick={saveNote} disabled={!noteBody.trim() || savingNote}>
              {savingNote ? 'Saving…' : 'Save note'}
            </Button>
          </>
        }
      >
        <Field label="Note" htmlFor="case-note-body">
          <Textarea
            id="case-note-body"
            rows={5}
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
          />
        </Field>
      </Dialog>
    </div>
  );
}

function AssignCell({
  c,
  partnerStaffRoster,
}: {
  c: WioaCaseSummary;
  partnerStaffRoster: LearnerRecord[];
}) {
  const router = useRouter();
  const [assigning, setAssigning] = useState(false);

  async function assign(partnerStaffId: string) {
    setAssigning(true);
    const result = await assignWioaCasePartnerStaff(c.id, partnerStaffId || null);
    if (result.ok) {
      toast.success(partnerStaffId ? 'Case assigned' : 'Case unassigned');
      router.refresh();
    } else {
      showActionError(result.error);
    }
    setAssigning(false);
  }

  return (
    <div onClick={(e) => e.stopPropagation()}>
      {/* Radix reserves "" for "no value" — "unassigned" is a real sentinel translated back
          to '' at the call site, which assign() already treats as "unassign"
          (`partnerStaffId || null`). */}
      <Select
        value={c.assignedPartnerStaffId ?? 'unassigned'}
        disabled={assigning}
        onValueChange={(v) => assign(v === 'unassigned' ? '' : v)}
      >
        <SelectTrigger
          aria-label={`Assigned partner staff for ${c.learnerName}`}
          style={{ height: 30, fontSize: 12.5 }}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="unassigned">Unassigned</SelectItem>
          {partnerStaffRoster.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ActionsCell({
  c,
  basePath,
  onAddNote,
}: {
  c: WioaCaseSummary;
  basePath: '/coordinator' | '/partner';
  onAddNote: (caseId: string, learnerName: string) => void;
}) {
  const router = useRouter();
  const [sendingReminder, setSendingReminder] = useState(false);

  async function remind() {
    setSendingReminder(true);
    const result = await sendWioaCaseReminder(c.id);
    if (result.ok) {
      toast.success(`Reminder sent to ${c.learnerName}`);
      router.refresh();
    } else {
      showActionError(result.error);
    }
    setSendingReminder(false);
  }

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <RowActionsMenu label={`Actions for ${c.learnerName}`}>
        <DropdownMenuItem onSelect={() => router.push(`${basePath}/${c.id}`)}>
          <Icon name="chevron-right" className="h-4 w-4" />
          View case
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={remind} disabled={sendingReminder}>
          <Icon name="mail" className="h-4 w-4" />
          {sendingReminder ? 'Sending…' : 'Send document reminder'}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAddNote(c.id, c.learnerName)}>
          <Icon name="message-circle" className="h-4 w-4" />
          Add note
        </DropdownMenuItem>
      </RowActionsMenu>
    </div>
  );
}
