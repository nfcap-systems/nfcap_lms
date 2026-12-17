'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { getCourseStatus } from '@/lib/course-status';
import { getInitials } from '@/lib/utils';
import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { LearnerFundingStatus } from '@/lib/data/wioa';
import { Badge, DataTable, DataTableCard, DataTableCardHeader, StateCard } from '@/components/ui';
import { DropdownMenuItem } from '@/components/admin-ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { Icon } from '@/components/icons';
import { downloadCsvFile } from '@/lib/download';

type RowStatus = 'pending' | 'complete' | 'active' | 'funding';

type LearnerRow = {
  learner: LearnerRecord;
  enrolledCount: number;
  totalCourses: number;
  pendingCount: number;
  pathway: string | null;
  cohortName: string | null;
  fundingStatus: LearnerFundingStatus;
  activityTier: 'active' | 'week' | 'stale';
  rowStatus: RowStatus;
};

const DAY_MS = 86_400_000;
const PAGE_SIZE = 10;

const rowStatusBadge: Record<
  RowStatus,
  { tone: 'pending' | 'success' | 'info' | 'neutral'; label: string }
> = {
  pending: { tone: 'pending', label: '● Pending review' },
  complete: { tone: 'success', label: '✓ Complete' },
  active: { tone: 'info', label: '● Active' },
  funding: { tone: 'neutral', label: '' }, // label filled in from fundingStatus at render time
};

const fundingLabel: Record<LearnerFundingStatus, string> = {
  funded: '● Funded',
  pending: '● Pending review',
  wioa_interest: '● WIOA interest',
  self_pay: 'Self-pay',
};

// 'wioa_interest' reuses the 'pending' (amber/attention) tone — it's an actionable item for staff,
// not a neutral/inert state like true self-pay.
const fundingTone: Record<LearnerFundingStatus, 'pending' | 'success' | 'info' | 'neutral'> = {
  funded: 'success',
  pending: 'pending',
  wioa_interest: 'pending',
  self_pay: 'neutral',
};

export function LearnersRosterView({
  learners,
  courses,
  progressByLearner,
  cohortMembershipByLearner,
  fundingStatusByLearner,
  fundedCaseCount,
}: {
  learners: LearnerRecord[];
  courses: AdminCourse[];
  progressByLearner: Record<string, Record<string, CourseProgress>>;
  cohortMembershipByLearner: Map<string, { cohortId: string; cohortName: string }>;
  fundingStatusByLearner: Record<string, LearnerFundingStatus>;
  fundedCaseCount: number;
}) {
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [pathwayFilter, setPathwayFilter] = useState('all');
  const [cohortFilter, setCohortFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RowStatus>('all');
  const [fundingFilter, setFundingFilter] = useState<'all' | LearnerFundingStatus>('all');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<'list' | 'grid'>('list');

  const rows: LearnerRow[] = useMemo(
    () =>
      learners
        .map((learner) => {
          const progress = progressByLearner[learner.id] ?? {};
          const enrolledCourses = courses.filter((c) => progress[c.id]?.enrolled);
          const enrolledCount = enrolledCourses.length;
          const pendingCount = courses.filter(
            (c) => getCourseStatus(c, progress[c.id]) === 'pending-verification',
          ).length;

          let lastActivityAt = 0;
          for (const c of enrolledCourses) {
            const p = progress[c.id]!;
            const candidates = [
              new Date(p.enrolledAt).getTime(),
              p.evidence ? new Date(p.evidence.submittedAt).getTime() : 0,
              p.evidence?.statusUpdatedAt ? new Date(p.evidence.statusUpdatedAt).getTime() : 0,
              p.quizAttempt ? new Date(p.quizAttempt.submittedAt).getTime() : 0,
            ];
            lastActivityAt = Math.max(lastActivityAt, ...candidates);
          }
          const daysSinceActivity =
            lastActivityAt === 0 ? Infinity : (now - lastActivityAt) / DAY_MS;
          const activityTier: LearnerRow['activityTier'] =
            daysSinceActivity <= 1 ? 'active' : daysSinceActivity <= 7 ? 'week' : 'stale';

          const allEnrolledComplete =
            enrolledCount > 0 &&
            enrolledCourses.every((c) => getCourseStatus(c, progress[c.id]) === 'verified');
          const hasStarted = enrolledCourses.some((c) => {
            const p = progress[c.id]!;
            return p.completedLessonIds.length > 0 || p.quizAttempt || p.evidence;
          });

          const fundingStatus = fundingStatusByLearner[learner.id] ?? 'self_pay';
          const rowStatus: RowStatus =
            pendingCount > 0
              ? 'pending'
              : allEnrolledComplete
                ? 'complete'
                : hasStarted
                  ? 'active'
                  : 'funding';

          const cohort = cohortMembershipByLearner.get(learner.id) ?? null;

          return {
            learner,
            enrolledCount,
            totalCourses: courses.length,
            pendingCount,
            pathway: enrolledCourses[0]?.category ?? null,
            cohortName: cohort?.cohortName ?? null,
            fundingStatus,
            activityTier,
            rowStatus,
          };
        })
        .sort((a, b) => a.learner.name.localeCompare(b.learner.name)),
    [learners, courses, progressByLearner, cohortMembershipByLearner, fundingStatusByLearner, now],
  );

  const pathwayOptions = useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.pathway).filter((p): p is string => Boolean(p)))).sort(),
    [rows],
  );
  const cohortOptions = useMemo(
    () =>
      Array.from(
        new Set(rows.map((r) => r.cohortName).filter((c): c is string => Boolean(c))),
      ).sort(),
    [rows],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (pathwayFilter !== 'all' && row.pathway !== pathwayFilter) return false;
      if (cohortFilter !== 'all' && row.cohortName !== cohortFilter) return false;
      if (statusFilter !== 'all' && row.rowStatus !== statusFilter) return false;
      if (fundingFilter !== 'all' && row.fundingStatus !== fundingFilter) return false;
      if (!query) return true;
      return (
        row.learner.name.toLowerCase().includes(query) ||
        row.learner.email.toLowerCase().includes(query)
      );
    });
  }, [rows, search, pathwayFilter, cohortFilter, statusFilter, fundingFilter]);

  const kpis = useMemo(
    () => ({
      total: rows.length,
      activeThisWeek: rows.filter((r) => r.activityTier !== 'stale').length,
      pendingReview: rows.reduce((sum, r) => sum + r.pendingCount, 0),
    }),
    [rows],
  );

  function exportCsv() {
    const header = ['Name', 'Email', 'Pathway', 'Cohort', 'Courses', 'Status', 'Funding'];
    const csvRows = filtered.map((row) =>
      [
        row.learner.name,
        row.learner.email,
        row.pathway ?? '',
        row.cohortName ?? '',
        `${row.enrolledCount} of ${row.totalCourses}`,
        row.rowStatus === 'funding'
          ? fundingLabel[row.fundingStatus]
          : rowStatusBadge[row.rowStatus].label,
        fundingLabel[row.fundingStatus],
      ]
        .map((field) => `"${String(field).replace(/"/g, '""')}"`)
        .join(','),
    );
    const csv = [header.join(','), ...csvRows].join('\n');
    downloadCsvFile(`learners-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  if (rows.length === 0) {
    return (
      <StateCard
        icon={<Icon name="users" className="h-5 w-5" />}
        title="No learners yet"
        description="Learners will appear here once they sign up."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="pagehdr">
        <div>
          <h1>Learners</h1>
          <p>{rows.length} learners across every pathway.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
          {/* No admin-initiated learner-creation flow exists anywhere in the app yet — disabled
              rather than fabricated, same pattern as the Dashboard's "Add Learner" button. */}
          <button type="button" className="btn-primary btn-sm" disabled title="Not yet built">
            + Add Learner
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16 }}>
        <div className="mcard">
          <div className="ic">
            <Icon name="users" className="h-4 w-4" />
          </div>
          <span className="l">Total</span>
          <span className="n">{kpis.total}</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="check" className="h-4 w-4" />
          </div>
          <span className="l">Active this week</span>
          <span className="n">{kpis.activeThisWeek}</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="clock" className="h-4 w-4" />
          </div>
          <span className="l">Pending review</span>
          <span className="n">{kpis.pendingReview}</span>
        </div>
        <div className="mcard">
          <div className="ic">
            <Icon name="bar-chart" className="h-4 w-4" />
          </div>
          <span className="l">Funded (WIOA)</span>
          <span className="n">{fundedCaseCount}</span>
        </div>
      </div>

      <DataTableCard>
        <DataTableCardHeader
          title="All learners"
          description="Manage trainee enrollment, progress and funding status."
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
                  placeholder="Search learners..."
                  aria-label="Search learners"
                />
              </div>
              <button type="button" className="dtbtn" onClick={exportCsv}>
                <Icon name="download" className="h-3.5 w-3.5" />
                Export
              </button>
            </>
          }
        />

        <div className="dt-filters-row">
          <div className="dt-filter-group">
            <div className="dt-filter">
              <span className="lbl">Pathway:</span>
              <Select
                value={pathwayFilter}
                onValueChange={(v) => {
                  setPathwayFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by pathway">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {pathwayOptions.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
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
            <div className="dt-filter">
              <span className="lbl">Status:</span>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v as 'all' | RowStatus);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="pending">Pending review</SelectItem>
                  <SelectItem value="complete">Complete</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="funding">Self-pay / not started</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="dt-filter">
            <span className="lbl">Funding:</span>
            <Select
              value={fundingFilter}
              onValueChange={(v) => {
                setFundingFilter(v as 'all' | LearnerFundingStatus);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by funding">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="funded">Funded</SelectItem>
                <SelectItem value="pending">Pending review</SelectItem>
                <SelectItem value="wioa_interest">WIOA interest — awaiting outreach</SelectItem>
                <SelectItem value="self_pay">Self-pay</SelectItem>
              </SelectContent>
            </Select>
          </div>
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
        </div>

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
              No learners found.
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
              {filtered.map((row) => {
                const badge =
                  row.rowStatus === 'funding'
                    ? {
                        tone: fundingTone[row.fundingStatus],
                        label: fundingLabel[row.fundingStatus],
                      }
                    : rowStatusBadge[row.rowStatus];
                return (
                  <Link
                    key={row.learner.id}
                    href={`/admin/learners/${row.learner.id}`}
                    className="panel"
                    style={{ textAlign: 'left', display: 'block' }}
                  >
                    <div className="rowname" style={{ marginBottom: 10 }}>
                      <div className="av-wrap">
                        <div className="av">{getInitials(row.learner.name)}</div>
                        <div className={`av-dot ${row.activityTier}`} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14.5 }}>{row.learner.name}</div>
                        <div className="meta">{row.learner.email}</div>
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
                      {row.pathway ?? '—'} · {row.cohortName ?? 'No cohort'}
                      <br />
                      {row.enrolledCount} of {row.totalCourses} enrolled
                    </div>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </Link>
                );
              })}
            </div>
          )
        ) : (
          <DataTable
            rows={filtered}
            rowKey={(r) => r.learner.id}
            selectable
            pageSize={PAGE_SIZE}
            page={page}
            onPageChange={setPage}
            empty="No learners found."
            columns={[
              {
                header: 'Learner',
                cell: (row) => (
                  <Link href={`/admin/learners/${row.learner.id}`} className="rowname">
                    <div className="av-wrap">
                      <div className="av">{getInitials(row.learner.name)}</div>
                      <div className={`av-dot ${row.activityTier}`} />
                    </div>
                    <div>
                      <div>{row.learner.name}</div>
                      <div className="meta">{row.learner.email}</div>
                    </div>
                  </Link>
                ),
              },
              {
                header: 'Pathway / Cohort',
                cell: (row) => (
                  <div className="rowpathway">
                    {row.pathway ?? '—'}
                    <div className="sub">{row.cohortName ?? 'No cohort'}</div>
                  </div>
                ),
              },
              {
                header: 'Courses',
                cell: (row) => `${row.enrolledCount} of ${row.totalCourses} enrolled`,
              },
              {
                header: 'Status',
                cell: (row) => {
                  const badge =
                    row.rowStatus === 'funding'
                      ? {
                          tone: fundingTone[row.fundingStatus],
                          label: fundingLabel[row.fundingStatus],
                        }
                      : rowStatusBadge[row.rowStatus];
                  return <Badge tone={badge.tone}>{badge.label}</Badge>;
                },
              },
            ]}
            rowActionsLabel={(row) => `Actions for ${row.learner.name}`}
            rowActions={(row) => (
              <DropdownMenuItem onSelect={() => router.push(`/admin/learners/${row.learner.id}`)}>
                <Icon name="chevron-right" className="h-4 w-4" />
                View learner
              </DropdownMenuItem>
            )}
          />
        )}
      </DataTableCard>
    </div>
  );
}
