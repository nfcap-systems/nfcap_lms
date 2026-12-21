'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/icons';
import {
  Badge,
  DataTable,
  DataTableCard,
  DataTableCardHeader,
  DataTableFilters,
  StateCard,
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
import type { StalledCase } from '@/lib/data/wioa';
import { WIOA_STATUS_LABEL, WIOA_STATUS_PHASE, type WioaUiPhase } from '@/lib/wioa/status';
import { downloadCsvFile } from '@/lib/download';

const PHASE_TONE: Record<WioaUiPhase, StatusTone> = {
  Registration: 'neutral',
  Matching: 'neutral',
  Contact: 'pending',
  'Eligibility Process': 'pending',
  'Eligibility Review': 'pending',
  Closed: 'danger',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function toCsv(cases: StalledCase[]): string {
  const header = ['Learner', 'Workforce board', 'Status', 'Stalled since (days)', 'Likely cause'];
  const rows = cases.map((c) => [
    c.learnerName,
    c.boardName ?? '',
    WIOA_STATUS_LABEL[c.status],
    String(c.daysStalled),
    c.likelyCause,
  ]);
  return [header, ...rows]
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function StalledCasesView({
  cases,
  totalCaseCount,
}: {
  cases: StalledCase[];
  totalCaseCount: number;
}) {
  const router = useRouter();
  const [boardFilter, setBoardFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const boards = useMemo(
    () => Array.from(new Set(cases.map((c) => c.boardName).filter((b): b is string => !!b))).sort(),
    [cases],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (boardFilter !== 'all' && c.boardName !== boardFilter) return false;
      if (q && !c.learnerName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [cases, boardFilter, search]);

  const longestStalled = cases[0]?.daysStalled ?? 0;
  const pctOfTotal =
    totalCaseCount === 0 ? 0 : Math.round((cases.length / totalCaseCount) * 100 * 10) / 10;

  function exportCsv() {
    downloadCsvFile(`stalled-cases-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(filtered));
  }

  if (cases.length === 0) {
    return (
      <StateCard
        icon={<Icon name="check" className="h-5 w-5" />}
        title="No stalled cases"
        description="Every case has had a status change in the last 14 days."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 16 }}>
        <div className="mcard">
          <div
            className="ic"
            style={{ background: 'var(--status-problem-bg)', color: 'var(--status-problem)' }}
          >
            <Icon name="alert-circle" className="h-4 w-4" />
          </div>
          <span className="l">Stalled cases</span>
          <span className="n">{cases.length}</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="clock" className="h-4 w-4" />
          </div>
          <span className="l">Longest stalled</span>
          <span className="n">{longestStalled} days</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="clipboard" className="h-4 w-4" />
          </div>
          <span className="l">Of {totalCaseCount} total cases</span>
          <span className="n">{pctOfTotal}%</span>
        </div>
      </div>

      <DataTableCard>
        <DataTableCardHeader
          title="Stalled cases"
          description="No status change in 14 or more days — a pre-filtered view of All Cases, not a separate dataset."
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
                  placeholder="Search cases..."
                  aria-label="Search stalled cases"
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
              <span className="lbl">Workforce board:</span>
              <Select
                value={boardFilter}
                onValueChange={(v) => {
                  setBoardFilter(v);
                  setPage(1);
                }}
              >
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
            <div className="dt-filter">
              <span className="lbl">Threshold:</span> 14+ days
            </div>
          </div>
        </DataTableFilters>

        <DataTable
          rows={filtered}
          rowKey={(c) => c.id}
          page={page}
          onPageChange={setPage}
          rowProps={(c) => ({
            className: 'clickable-row',
            onClick: () => router.push(`/coordinator/${c.id}`),
          })}
          columns={[
            {
              header: 'Case',
              cell: (c) => (
                <div className="rowname">
                  <div className="av-wrap">
                    <div className="av">{initials(c.learnerName)}</div>
                  </div>
                  <div>
                    <div>{c.learnerName}</div>
                    <div className="meta">{c.courseTitle}</div>
                  </div>
                </div>
              ),
            },
            {
              header: 'Workforce board',
              cell: (c) => (
                <div className="rowboard">{c.boardName ?? 'No workforce board matched'}</div>
              ),
            },
            {
              header: 'Status',
              cell: (c) => (
                <Badge tone={PHASE_TONE[WIOA_STATUS_PHASE[c.status]]}>
                  {WIOA_STATUS_LABEL[c.status]}
                </Badge>
              ),
            },
            {
              header: 'Stalled since',
              cell: (c) => <span className="stalled-tag">{c.daysStalled} days</span>,
            },
            { header: 'Likely cause', cell: (c) => c.likelyCause },
          ]}
          rowActionsLabel={(c) => `Actions for ${c.learnerName}`}
          rowActions={(c) => (
            <DropdownMenuItem onSelect={() => router.push(`/coordinator/${c.id}`)}>
              <Icon name="chevron-right" className="h-4 w-4" />
              View case
            </DropdownMenuItem>
          )}
        />
      </DataTableCard>
    </div>
  );
}
