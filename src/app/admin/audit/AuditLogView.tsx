'use client';

import { useMemo, useState } from 'react';

import type { AuditLogEntry } from '@/lib/actions/audit';
import { Badge, DataTable, StateCard } from '@/components/ui';
import { Icon } from '@/components/icons';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { downloadCsvFile } from '@/lib/download';

function toCsv(entries: AuditLogEntry[]): string {
  const header = [
    'createdAt',
    'actorId',
    'actorRole',
    'action',
    'targetType',
    'targetId',
    'metadata',
  ];
  const rows = entries.map((e) =>
    [
      e.createdAt.toISOString(),
      e.actorId,
      e.actorRole,
      e.action,
      e.targetType,
      e.targetId ?? '',
      e.metadata ? JSON.stringify(e.metadata) : '',
    ]
      .map((field) => `"${String(field).replace(/"/g, '""')}"`)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

function downloadCsv(entries: AuditLogEntry[]) {
  const csv = toCsv(entries);
  downloadCsvFile(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

function actionTone(action: string): 'success' | 'pending' | 'danger' | 'info' | 'neutral' {
  if (action.includes('approved') || action.includes('Funded')) return 'success';
  if (action.includes('rejected')) return 'danger';
  if (action.includes('pending')) return 'pending';
  return 'neutral';
}

const PAGE_SIZE = 20;

export function AuditLogView({ entries }: { entries: AuditLogEntry[] }) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [dateRange, setDateRange] = useState<'7d' | '30d' | 'all'>('7d');
  const [page, setPage] = useState(1);
  const [now] = useState(() => Date.now());
  const [expanded, setExpanded] = useState<string | null>(null);

  const actionTypes = useMemo(
    () => Array.from(new Set(entries.map((e) => e.action))).sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const cutoff = dateRange === 'all' ? null : now - (dateRange === '7d' ? 7 : 30) * 86_400_000;
    return entries.filter((e) => {
      if (actionFilter !== 'all' && e.action !== actionFilter) return false;
      if (cutoff !== null && e.createdAt.getTime() < cutoff) return false;
      if (!query) return true;
      return (
        e.action.toLowerCase().includes(query) ||
        e.actorId.toLowerCase().includes(query) ||
        e.actorRole.toLowerCase().includes(query) ||
        e.targetType.toLowerCase().includes(query)
      );
    });
  }, [entries, search, actionFilter, dateRange, now]);

  if (entries.length === 0) {
    return (
      <StateCard
        icon={<Icon name="file-text" className="h-5 w-5" />}
        title="No activity yet"
        description="Staff and system actions will appear here as they happen."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="pagehdr">
        <div>
          <h1>Audit Log</h1>
          <p>
            Who did what, and when — funding document views, evidence/document review decisions,
            WIOA case status changes, and course-unlock grants.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => downloadCsv(filtered)}
          >
            <Icon name="download" className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="dtsearch" style={{ flex: '1', maxWidth: 300 }}>
          <Icon name="search" className="h-3.5 w-3.5" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search actor or action..."
            aria-label="Search audit log"
          />
        </div>
        <Select
          value={actionFilter}
          onValueChange={(v) => {
            setActionFilter(v);
            setPage(1);
          }}
        >
          <SelectTrigger style={{ width: 200, height: 36 }} aria-label="Filter by action type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any action type</SelectItem>
            {actionTypes.map((action) => (
              <SelectItem key={action} value={action}>
                {action}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={dateRange}
          onValueChange={(v) => {
            setDateRange(v as '7d' | '30d' | 'all');
            setPage(1);
          }}
        >
          <SelectTrigger style={{ width: 160, height: 36 }} aria-label="Filter by date range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7d">Last 7 days</SelectItem>
            <SelectItem value="30d">Last 30 days</SelectItem>
            <SelectItem value="all">All time</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="panel" style={{ padding: 0, overflowX: 'auto', overflowY: 'hidden' }}>
        <DataTable
          rows={filtered}
          rowKey={(e) => e.id}
          pageSize={PAGE_SIZE}
          page={page}
          onPageChange={setPage}
          empty="No entries match this search."
          rowProps={(entry) => ({
            style: entry.metadata != null ? { cursor: 'pointer' } : undefined,
            onClick: () =>
              entry.metadata != null && setExpanded(expanded === entry.id ? null : entry.id),
          })}
          rowDetail={(entry) =>
            expanded === entry.id && entry.metadata != null ? (
              <pre
                style={{
                  overflowX: 'auto',
                  fontSize: 12,
                  color: 'var(--ink-muted)',
                  margin: 0,
                  padding: '8px 4px',
                  background: 'var(--surface-muted)',
                }}
              >
                {JSON.stringify(entry.metadata, null, 2)}
              </pre>
            ) : null
          }
          columns={[
            {
              header: 'Time',
              style: { whiteSpace: 'nowrap', color: 'var(--ink-muted)' },
              cell: (entry) => entry.createdAt.toLocaleString('en-US'),
            },
            {
              header: 'Actor',
              cell: (entry) => (
                <>
                  <Badge tone="neutral">{entry.actorRole}</Badge>{' '}
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{entry.actorId}</span>
                </>
              ),
            },
            {
              header: 'Action',
              cell: (entry) => <Badge tone={actionTone(entry.action)}>{entry.action}</Badge>,
            },
            {
              header: 'Target',
              style: { color: 'var(--ink-muted)' },
              cell: (entry) => `${entry.targetType}${entry.targetId ? ` #${entry.targetId}` : ''}`,
            },
            {
              header: 'Details',
              style: { color: 'var(--ink-muted)', fontSize: 12.5 },
              cell: (entry) =>
                entry.metadata != null
                  ? expanded === entry.id
                    ? 'Hide details'
                    : 'View details'
                  : '—',
            },
          ]}
        />
      </div>
    </div>
  );
}
