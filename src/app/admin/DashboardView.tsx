'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import { getInitials } from '@/lib/utils';
import { getCourseStatus, courseStatusLabel, courseStatusTone } from '@/lib/course-status';
import type { LearnerRecord } from '@/lib/data/learners';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { UpcomingAppointment, LearnerFundingStatus } from '@/lib/data/wioa';
import { Badge, DataTable } from '@/components/ui';
import { NewCourseDialog } from '@/components/admin-shell/quick-create/NewCourseDialog';
import { NewWorkforceBoardDialog } from '@/components/admin-shell/quick-create/NewWorkforceBoardDialog';
import { DropdownMenuItem } from '@/components/admin-ui/dropdown-menu';
import { Icon } from '@/components/icons';
import { formatTimeSpent } from '@/lib/format-time-spent';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/admin-ui/chart';

type DashboardProps = {
  courses: AdminCourse[];
  learners: LearnerRecord[];
  progressByLearner: Record<string, Record<string, CourseProgress>>;
  upcomingAppointments: UpcomingAppointment[];
  fundingStatusByLearner: Record<string, LearnerFundingStatus>;
  fundedCaseCount: number;
  adminName: string;
};

function timeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const fundingStatusBadge: Record<
  LearnerFundingStatus,
  { tone: 'success' | 'pending' | 'neutral'; label: string }
> = {
  funded: { tone: 'success', label: '● Funded' },
  pending: { tone: 'pending', label: '● Pending review' },
  wioa_interest: { tone: 'pending', label: '● WIOA interest' },
  self_pay: { tone: 'neutral', label: 'Self-pay' },
};

const DAY_MS = 86_400_000;

/** A learner's most-recently-active enrolled course, by the most recent real timestamp we have
 * (enrollment, evidence submission/review, or quiz attempt) — lesson-completion events have a
 * real `completedAt` in the DB (prisma/schema.prisma's CompletedLesson) but aren't surfaced on
 * `CourseProgress.completedLessonIds` (just an id array), so a lesson-only-progress learner with
 * no other activity won't update this timestamp. Flagged in docs/plans/admin-ui-parity.md rather
 * than silently treated as complete coverage. */
function lastActivity(
  courses: AdminCourse[],
  progress: Record<string, CourseProgress>,
): { course: AdminCourse; progress: CourseProgress; at: number } | null {
  let best: { course: AdminCourse; progress: CourseProgress; at: number } | null = null;
  for (const course of courses) {
    const p = progress[course.id];
    if (!p?.enrolled) continue;
    const candidates = [
      new Date(p.enrolledAt).getTime(),
      p.evidence ? new Date(p.evidence.submittedAt).getTime() : 0,
      p.evidence?.statusUpdatedAt ? new Date(p.evidence.statusUpdatedAt).getTime() : 0,
      p.quizAttempt ? new Date(p.quizAttempt.submittedAt).getTime() : 0,
    ];
    const at = Math.max(...candidates);
    if (!best || at > best.at) best = { course, progress: p, at };
  }
  return best;
}

function formatRelative(at: number): string {
  const hours = (Date.now() - at) / (1000 * 60 * 60);
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${Math.round(hours)}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  // Pinned to 'en-US' rather than the environment's default locale (`undefined`) — the server's
  // locale and the browser's can disagree (e.g. en-US "Nov 25" vs en-GB "25 Nov"), which is a
  // real SSR/hydration text mismatch (React error #418) that forces this whole page to discard
  // and re-render client-side. That's what caused the admin shell's border/Quick Create button
  // to intermittently go missing on first load — confirmed via the browser console, not guessed.
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Real month-over-month delta: current count vs the count whose real timestamp was already
 * ≥30 days old. Returns null when there's no honest basis for a percentage (no data 30 days ago
 * to divide by) — callers render a neutral state rather than a fabricated number. */
function trendPct(current: number, thirtyDaysAgo: number): { pct: number; up: boolean } | null {
  if (thirtyDaysAgo === 0) return null;
  const pct = Math.round(((current - thirtyDaysAgo) / thirtyDaysAgo) * 100);
  return { pct, up: pct >= 0 };
}

export function DashboardView({
  courses,
  learners,
  progressByLearner,
  upcomingAppointments,
  fundingStatusByLearner,
  fundedCaseCount,
  adminName,
}: DashboardProps) {
  const [now] = useState(() => Date.now());
  const cutoff30 = now - 30 * DAY_MS;

  const pendingReviews = learners
    .flatMap((learner) => {
      const progress = progressByLearner[learner.id] ?? {};
      return courses
        .filter((c) => progress[c.id]?.evidence?.status === 'pending')
        .map((c) => ({ learner, course: c, evidence: progress[c.id]!.evidence! }));
    })
    .sort(
      (a, b) =>
        new Date(a.evidence.submittedAt).getTime() - new Date(b.evidence.submittedAt).getTime(),
    );

  let enrolledNow = 0;
  let enrolledThirtyDaysAgo = 0;
  for (const learner of learners) {
    const progress = progressByLearner[learner.id] ?? {};
    for (const c of courses) {
      const p = progress[c.id];
      if (!p?.enrolled) continue;
      enrolledNow += 1;
      if (new Date(p.enrolledAt).getTime() <= cutoff30) enrolledThirtyDaysAgo += 1;
    }
  }

  // Classroom time logged by every learner across every course, from the heartbeat totals already
  // loaded for this page. Totals to date, not "this week": the data is a running total per lesson.
  const timeByLearner = learners.map((learner) =>
    Object.values(progressByLearner[learner.id] ?? {}).reduce(
      (sum, p) => sum + (p?.timeSpentSeconds ?? 0),
      0,
    ),
  );
  const totalTimeSeconds = timeByLearner.reduce((a, b) => a + b, 0);
  const learnersWithTime = timeByLearner.filter((s) => s > 0).length;

  const learnersThirtyDaysAgo = learners.filter((l) => l.createdAt.getTime() <= cutoff30).length;

  const kpis = [
    {
      label: 'Total Learners',
      value: learners.length,
      icon: 'users' as const,
      trend: trendPct(learners.length, learnersThirtyDaysAgo),
    },
    {
      label: 'Active Enrollments',
      value: enrolledNow,
      icon: 'book' as const,
      trend: trendPct(enrolledNow, enrolledThirtyDaysAgo),
    },
    {
      label: 'Pending Evidence Reviews',
      value: pendingReviews.length,
      icon: 'clock' as const,
      // No status-history table for EvidenceSubmission — "pending 30 days ago" can't be
      // reconstructed from a live count, only from an event log this app doesn't have. Honest
      // omission, not a missed computation (docs/plans/admin-ui-parity.md).
      trend: null,
    },
    {
      label: 'Funded Cases (WIOA)',
      value: fundedCaseCount,
      icon: 'bar-chart' as const,
      // No status-history table for WioaCase either — same honest-omission reasoning as
      // Pending Evidence Reviews above.
      trend: null,
    },
  ];

  const evidenceByWeek = (() => {
    const buckets = [0, 1, 2, 3].map(() => ({ approved: 0, pending: 0, rejected: 0 }));
    for (const learner of learners) {
      const progress = progressByLearner[learner.id] ?? {};
      for (const course of courses) {
        const evidence = progress[course.id]?.evidence;
        if (!evidence) continue;
        const daysAgo = (now - new Date(evidence.submittedAt).getTime()) / DAY_MS;
        if (daysAgo < 0 || daysAgo >= 28) continue;
        const weekFromNow = Math.floor(daysAgo / 7); // 0 = this week ... 3 = 3 weeks ago
        const bucket = buckets[3 - weekFromNow];
        if (evidence.status === 'approved') bucket.approved += 1;
        else if (evidence.status === 'pending') bucket.pending += 1;
        else if (evidence.status === 'rejected') bucket.rejected += 1;
      }
    }
    return buckets.map((b, i) => ({ week: `Wk ${i + 1}`, ...b }));
  })();

  const performanceByCourse = courses
    .map((course) => {
      const scored = learners
        .map((learner) => ({
          learner,
          attempt: progressByLearner[learner.id]?.[course.id]?.quizAttempt,
        }))
        .filter(
          (row): row is { learner: LearnerRecord; attempt: NonNullable<typeof row.attempt> } =>
            Boolean(row.attempt),
        )
        .sort((a, b) => b.attempt.scorePercent - a.attempt.scorePercent);

      if (scored.length === 0) return null;

      const avgScore = Math.round(
        scored.reduce((sum, row) => sum + row.attempt.scorePercent, 0) / scored.length,
      );
      const topScorers = scored.slice(0, 3).map((row) => ({
        initials: getInitials(row.learner.name),
        name: row.learner.name,
        score: Math.round(row.attempt.scorePercent),
      }));

      return { course: course.title, avgScore, topScorers };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  const recentLearners = learners
    .map((learner) => {
      const progress = progressByLearner[learner.id] ?? {};
      const activity = lastActivity(courses, progress);
      return { learner, activity };
    })
    .filter((row) => row.activity !== null)
    .sort((a, b) => b.activity!.at - a.activity!.at)
    .slice(0, 6);

  const overdue = pendingReviews.filter((r) => daysWaiting(r.evidence.submittedAt) >= 3).length;
  const oldestDays = pendingReviews[0] ? daysWaiting(pendingReviews[0].evidence.submittedAt) : 0;

  const statusCounts = { done: 0, active: 0, notStarted: 0 };
  for (const learner of learners) {
    const progress = progressByLearner[learner.id] ?? {};
    for (const c of courses) {
      if (!progress[c.id]?.enrolled) continue;
      const status = getCourseStatus(c, progress[c.id]);
      if (status === 'verified') statusCounts.done += 1;
      else if (status === 'not-started') statusCounts.notStarted += 1;
      else statusCounts.active += 1;
    }
  }
  const pct = (n: number) => (enrolledNow ? Math.round((n / enrolledNow) * 100) : 0);
  const donePct = pct(statusCounts.done);
  const activePct = pct(statusCounts.active);

  const topScorers = learners
    .map((learner) => {
      const attempts = courses.flatMap(
        (c) => progressByLearner[learner.id]?.[c.id]?.quizAttempt ?? [],
      );
      const best = attempts.sort((a, b) => b.scorePercent - a.scorePercent)[0];
      return best ? { learner, score: Math.round(best.scorePercent) } : null;
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const learnerNameById = new Map(learners.map((l) => [l.id, l.name]));
  const [courseOpen, setCourseOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="dash-grid">
        <div className="dash-head">
          <div className="pagehdr">
            <div>
              <h1>Admin Dashboard</h1>
              {/* suppressHydrationWarning: server and browser local hour can straddle a
                  morning/afternoon/evening boundary — see the original note in git history
                  (React error #418 broke first-load styling). Cosmetic text, safe to differ. */}
              <p suppressHydrationWarning>
                {timeOfDayGreeting()}, {adminName}. Here&apos;s what needs you today.
              </p>
            </div>
          </div>
          <div className="qa-row">
            <button type="button" className="qa-item" onClick={() => setCourseOpen(true)}>
              <span className="qa-ic" style={{ background: '#2563eb' }}>
                <Icon name="layers" className="h-3.5 w-3.5" />
              </span>
              New course <em>+</em>
            </button>
            <Link href="/admin/cohorts" className="qa-item">
              <span className="qa-ic" style={{ background: '#7c3aed' }}>
                <Icon name="users" className="h-3.5 w-3.5" />
              </span>
              New cohort <em>+</em>
            </Link>
            <button type="button" className="qa-item" onClick={() => setBoardOpen(true)}>
              <span className="qa-ic" style={{ background: '#0d9488' }}>
                <Icon name="map-pin" className="h-3.5 w-3.5" />
              </span>
              Workforce board <em>+</em>
            </button>
            <Link href="/admin/announcements" className="qa-item">
              <span className="qa-ic" style={{ background: '#ea580c' }}>
                <Icon name="bell" className="h-3.5 w-3.5" />
              </span>
              Announcement <em>+</em>
            </Link>
          </div>
        </div>

        <div className="dash-main">
          <div className="dash-row2">
            <div className="mcard">
              <div className="card-head">
                <h2>Review queue</h2>
                <span>Evidence</span>
              </div>
              <span className="n">{pendingReviews.length}</span>
              <span className="l">
                {pendingReviews.length === 0
                  ? 'nothing waiting'
                  : `waiting · oldest ${oldestDays}d`}
              </span>
              <Link href="/admin/reviews" className="card-foot">
                See all reviews <span>›</span>
              </Link>
            </div>
            <div className="mcard">
              <div className="card-head">
                <h2>Enrollments</h2>
                <span>All courses</span>
              </div>
              <span className="n">
                {enrolledNow} <small>active</small>
              </span>
              <div className="dash-bar">
                <i style={{ width: `${donePct}%` }} />
              </div>
              <span className="l">
                {donePct}% completed · {statusCounts.active} in progress
              </span>
              <Link href="/admin/learners" className="card-foot">
                See all learners <span>›</span>
              </Link>
            </div>
          </div>

          <div className="dash-row2">
            <div className="panel dash-card">
              <div className="card-head">
                <h2>Learner progress</h2>
                <span>By status</span>
              </div>
              <div className="dash-donut-row">
                <div
                  className="dash-donut"
                  style={{
                    background: `conic-gradient(var(--chart-teal) 0 ${donePct}%, var(--chart-accent) 0 ${donePct + activePct}%, var(--ink-faint) 0 100%)`,
                  }}
                >
                  <div>
                    <span>Enrollments</span>
                    <b>{enrolledNow}</b>
                  </div>
                </div>
                <div className="dash-legend">
                  <span>
                    <em>
                      <i style={{ background: 'var(--chart-teal)' }} />
                      Completed
                    </em>
                    {donePct}%
                  </span>
                  <span>
                    <em>
                      <i style={{ background: 'var(--chart-accent)' }} />
                      In progress
                    </em>
                    {activePct}%
                  </span>
                  <span>
                    <em>
                      <i style={{ background: 'var(--ink-faint)' }} />
                      Not started
                    </em>
                    {enrolledNow ? 100 - donePct - activePct : 0}%
                  </span>
                </div>
              </div>
              <Link href="/admin/learners" className="card-foot">
                See all learners <span>›</span>
              </Link>
            </div>
            <div className="panel dash-card">
              <div className="card-head">
                <h2>Top quiz scorers</h2>
              </div>
              {topScorers.length === 0 ? (
                <p className="dash-empty">No quiz attempts recorded yet.</p>
              ) : (
                topScorers.map(({ learner, score }, i) => (
                  <Link
                    key={learner.id}
                    href={`/admin/learners/${learner.id}`}
                    className="dash-lrn"
                  >
                    <span>#{i + 1}</span>
                    <span className="av">{getInitials(learner.name)}</span>
                    <div>{learner.name}</div>
                    <b>{score}%</b>
                  </Link>
                ))
              )}
              <Link href="/admin/learners" className="card-foot">
                See all scores <span>›</span>
              </Link>
            </div>
          </div>

          <div className="panel dash-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="card-head" style={{ padding: '16px 20px 0' }}>
              <h2>Pending evidence reviews</h2>
            </div>
            {pendingReviews.length === 0 ? (
              <p className="dash-empty">No practical evidence is waiting on review.</p>
            ) : (
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th>Course</th>
                    <th>Waiting</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pendingReviews.slice(0, 6).map(({ learner, course, evidence }) => {
                    const days = daysWaiting(evidence.submittedAt);
                    const tone = urgencyTone(days);
                    return (
                      <tr key={`${learner.id}-${course.id}`}>
                        <td>{learner.name}</td>
                        <td>{course.title}</td>
                        <td>
                          <span className={`badge-sq ${tone}`}>
                            {days === 0 ? 'Today' : `${days}d`} · {urgencyLabel[tone]}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <Link
                            href={`/admin/learners/${learner.id}`}
                            className="btn-secondary btn-sm"
                          >
                            Review
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <Link href="/admin/reviews" className="card-foot" style={{ margin: 'auto 0 0' }}>
              View full queue <span>›</span>
            </Link>
          </div>
        </div>

        <div className="dash-rail">
          <div className="panel">
            <div className="card-head">
              <h2>At a glance</h2>
            </div>
            {kpis.map((kpi) => (
              <div className="dash-glance" key={kpi.label}>
                <span>{kpi.label}</span>
                <b>{kpi.value}</b>
              </div>
            ))}
          </div>
          <div className="panel">
            <div className="card-head">
              <h2>Learning time</h2>
            </div>
            <div className="dash-glance">
              <span>Total logged</span>
              <b>{formatTimeSpent(totalTimeSeconds)}</b>
            </div>
            <div className="dash-glance">
              <span>Avg. per active learner</span>
              <b>
                {learnersWithTime === 0
                  ? '—'
                  : formatTimeSpent(Math.round(totalTimeSeconds / learnersWithTime))}
              </b>
            </div>
            <div className="dash-glance">
              <span>Learners with time logged</span>
              <b>
                {learnersWithTime} of {learners.length}
              </b>
            </div>
            <Link href="/admin/analytics" className="card-foot" style={{ margin: 0 }}>
              Time by learner <span>›</span>
            </Link>
          </div>
          <div className="panel">
            <div className="card-head">
              <h2>Needs attention</h2>
            </div>
            {overdue === 0 && upcomingAppointments.length === 0 ? (
              <p className="dash-empty">Nothing needs you right now.</p>
            ) : null}
            {overdue > 0 && (
              <Link href="/admin/reviews" className="dash-todo">
                <i />
                <div>
                  {overdue} review{overdue === 1 ? '' : 's'} overdue
                  <small style={{ color: 'var(--status-problem)' }}>Oldest {oldestDays} days</small>
                </div>
              </Link>
            )}
            {upcomingAppointments.slice(0, 4).map((a) => (
              <div className="dash-todo" key={a.id}>
                <i />
                <div>
                  {appointmentTypeLabel[a.type]} —{' '}
                  {learnerNameById.get(a.learnerId) ?? 'Unknown learner'}
                  <small>
                    {new Date(a.scheduledAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })}
                    ,{' '}
                    {new Date(a.scheduledAt).toLocaleTimeString('en-US', {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </small>
                </div>
              </div>
            ))}
          </div>
          <EvidenceByWeekChart data={evidenceByWeek} />
          <PerformanceHighlights data={performanceByCourse} />
        </div>
        <RecentLearnersTable
          rows={recentLearners}
          courses={courses}
          totalLearners={learners.length}
          fundingStatusByLearner={fundingStatusByLearner}
        />
      </div>
      <NewCourseDialog open={courseOpen} onOpenChange={setCourseOpen} />
      <NewWorkforceBoardDialog open={boardOpen} onOpenChange={setBoardOpen} />
    </div>
  );
}

function daysWaiting(submittedAt: string): number {
  return Math.floor((Date.now() - new Date(submittedAt).getTime()) / DAY_MS);
}

function urgencyTone(days: number): 'red' | 'yellow' | 'green' {
  if (days >= 3) return 'red';
  if (days >= 1) return 'yellow';
  return 'green';
}

const urgencyLabel: Record<'red' | 'yellow' | 'green', string> = {
  red: 'Overdue',
  yellow: 'Due Soon',
  green: 'New',
};

const evidenceWeekChartConfig = {
  approved: { label: 'Approved', color: 'var(--chart-approved)' },
  pending: { label: 'Pending', color: 'var(--chart-pending)' },
  rejected: { label: 'Rejected', color: 'var(--chart-rejected)' },
} satisfies ChartConfig;

/** 7d/30d/Today switch matches the board (ADM02) visually; only "7d" is wired to real data this
 * batch — the other two are inert placeholders, flagged rather than faked
 * (docs/plans/admin-ui-parity.md). */
function EvidenceByWeekChart({
  data,
}: {
  data: { week: string; approved: number; pending: number; rejected: number }[];
}) {
  const [range, setRange] = useState<'today' | '7d' | '30d'>('7d');
  const hasData = data.some((d) => d.approved + d.pending + d.rejected > 0);

  return (
    <div className="panel dash-card" style={{ height: '100%' }}>
      <div className="card-head">
        <h2>Evidence submissions by week</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="segrange">
            <button
              type="button"
              className={range === 'today' ? 'on' : undefined}
              onClick={() => setRange('today')}
            >
              Today
            </button>
            <button
              type="button"
              className={range === '7d' ? 'on' : undefined}
              onClick={() => setRange('7d')}
            >
              7d
            </button>
            <button
              type="button"
              className={range === '30d' ? 'on' : undefined}
              onClick={() => setRange('30d')}
            >
              30d
            </button>
          </div>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          gap: 16,
          fontSize: 11.5,
          color: 'var(--ink-muted)',
          marginBottom: 10,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span
            style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--chart-approved)' }}
          />
          Approved
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span
            style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--chart-pending)' }}
          />
          Pending
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span
            style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--chart-rejected)' }}
          />
          Rejected
        </span>
      </div>
      {!hasData ? (
        <p className="dash-empty">No practical evidence submitted in the last 4 weeks.</p>
      ) : (
        <ChartContainer config={evidenceWeekChartConfig} className="h-55 w-full">
          <BarChart
            accessibilityLayer
            data={data}
            margin={{ left: 0, right: 0, top: 0, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--nfcap-border)" />
            <XAxis
              axisLine={false}
              dataKey="week"
              tickLine={false}
              tickMargin={10}
              tick={{ fill: 'var(--ink-muted)' }}
            />
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <Bar
              dataKey="approved"
              stackId="status"
              fill="var(--color-approved)"
              radius={[0, 0, 4, 4]}
            />
            <Bar dataKey="pending" stackId="status" fill="var(--color-pending)" />
            <Bar
              dataKey="rejected"
              stackId="status"
              fill="var(--color-rejected)"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ChartContainer>
      )}
    </div>
  );
}

function RecentLearnersTable({
  rows,
  courses,
  totalLearners,
  fundingStatusByLearner,
}: {
  rows: {
    learner: LearnerRecord;
    activity: { course: AdminCourse; progress: CourseProgress; at: number } | null;
  }[];
  courses: AdminCourse[];
  totalLearners: number;
  fundingStatusByLearner: Record<string, LearnerFundingStatus>;
}) {
  const router = useRouter();
  return (
    <div
      className="panel dash-full dash-table-card"
      style={{ padding: 0, overflowX: 'auto', overflowY: 'hidden' }}
    >
      <div
        style={{
          padding: '16px 20px',
          fontWeight: 600,
          fontSize: 14.5,
          borderBottom: '1px solid var(--nfcap-border)',
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        Recent learners
        <Link href="/admin/learners" style={{ fontSize: 12.5, fontWeight: 600 }}>
          View all learners →
        </Link>
      </div>
      {rows.length === 0 ? (
        <p
          style={{
            padding: '32px 20px',
            textAlign: 'center',
            fontSize: 13.5,
            color: 'var(--ink-muted)',
          }}
        >
          No learner activity yet.
        </p>
      ) : (
        <>
          <DataTable
            rows={rows}
            rowKey={({ learner }) => learner.id}
            selectable
            paginate={false}
            columns={[
              {
                header: 'Name',
                cell: ({ learner }) => (
                  <Link href={`/admin/learners/${learner.id}`} className="rowname">
                    <div className="av-wrap">
                      <div className="av">{getInitials(learner.name)}</div>
                    </div>
                    <div>{learner.name}</div>
                  </Link>
                ),
              },
              { header: 'Pathway', cell: ({ activity }) => activity!.course.category },
              {
                header: 'Progress',
                cell: ({ activity }) => {
                  const status = getCourseStatus(activity!.course, activity!.progress);
                  return <Badge tone={courseStatusTone[status]}>{courseStatusLabel[status]}</Badge>;
                },
              },
              {
                header: 'Last activity',
                cell: ({ activity }) => formatRelative(activity!.at),
                style: { color: 'var(--ink-muted)' },
              },
              {
                header: 'Status',
                cell: ({ learner }) => {
                  const fundingBadge =
                    fundingStatusBadge[fundingStatusByLearner[learner.id] ?? 'self_pay'];
                  return <Badge tone={fundingBadge.tone}>{fundingBadge.label}</Badge>;
                },
              },
            ]}
            rowActionsLabel={({ learner }) => `Actions for ${learner.name}`}
            rowActions={({ learner }) => (
              <DropdownMenuItem onSelect={() => router.push(`/admin/learners/${learner.id}`)}>
                <Icon name="chevron-right" className="h-4 w-4" />
                View learner
              </DropdownMenuItem>
            )}
          />
          <div className="table-footer">
            <span>
              Showing {rows.length} of {totalLearners}
            </span>
            <Link href="/admin/learners" style={{ color: 'var(--ink-muted)' }}>
              View full roster →
            </Link>
          </div>
        </>
      )}
      {courses.length === 0 && (
        <p style={{ padding: '0 20px 16px', fontSize: 12, color: 'var(--ink-faint)' }}>
          No courses yet.
        </p>
      )}
    </div>
  );
}

const appointmentTypeLabel: Record<UpcomingAppointment['type'], string> = {
  ORIENTATION: 'Orientation',
  INTAKE: 'Intake',
  FOLLOWUP: 'Follow-up',
};

const performanceChartConfig = {
  avgScore: { label: 'Avg. Score', color: 'var(--chart-accent)' },
} satisfies ChartConfig;

function PerformanceHighlightBar({
  height = 0,
  payload,
  width = 0,
  x = 0,
  y = 0,
}: {
  height?: number;
  payload?: { course: string; avgScore: number; topScorers: { initials: string; score: number }[] };
  width?: number;
  x?: number;
  y?: number;
}) {
  if (!payload) return null;

  const barHeight = Math.min(32, height);
  const barY = y + (height - barHeight) / 2;
  const radius = barHeight / 2;
  const fillWidth = Math.max(width * (payload.avgScore / 100), 86);
  const avatarSize = 20;
  const avatarStart = x + 8;
  const avatarY = barY + (barHeight - avatarSize) / 2;

  return (
    <g>
      <rect
        fill="color-mix(in oklch, var(--chart-accent) 16%, transparent)"
        height={barHeight}
        rx={radius}
        width={width}
        x={x}
        y={barY}
      />
      <rect
        fill="var(--chart-accent)"
        height={barHeight}
        rx={radius}
        width={fillWidth}
        x={x}
        y={barY}
      />
      {payload.topScorers.map((student, index) => (
        <g key={`${student.initials}-${index}`}>
          <circle
            cx={avatarStart + index * 14 + avatarSize / 2}
            cy={avatarY + avatarSize / 2}
            r={avatarSize / 2}
            fill="var(--nfcap-accent-contrast)"
            fillOpacity={0.9}
          />
          <text
            x={avatarStart + index * 14 + avatarSize / 2}
            y={avatarY + avatarSize / 2 + 1}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={8}
            fontWeight={600}
            fill="var(--chart-accent)"
          >
            {student.initials}
          </text>
        </g>
      ))}
      <text
        dominantBaseline="middle"
        x={x + width - 10}
        y={barY + barHeight / 2 + 0.5}
        textAnchor="end"
        fontSize={11}
        fontWeight={500}
        fill="var(--ink)"
      >
        {payload.avgScore}%
      </text>
    </g>
  );
}

function PerformanceHighlights({
  data,
}: {
  data: {
    course: string;
    avgScore: number;
    topScorers: { initials: string; name: string; score: number }[];
  }[];
}) {
  return (
    <div className="panel dash-card" style={{ height: '100%' }}>
      <div className="card-head">
        <h2>Performance Highlights</h2>
      </div>
      {data.length === 0 ? (
        <p className="dash-empty">No quiz attempts recorded yet.</p>
      ) : (
        <ChartContainer config={performanceChartConfig} className="h-70 w-full">
          <BarChart
            accessibilityLayer
            data={data}
            layout="vertical"
            margin={{ bottom: 0, left: 0, right: 8, top: 0 }}
          >
            <CartesianGrid horizontal={false} strokeDasharray="4 4" stroke="var(--nfcap-border)" />
            <XAxis
              axisLine={false}
              domain={[0, 100]}
              tickLine={false}
              tickMargin={10}
              type="number"
              tick={{ fill: 'var(--ink-muted)' }}
            />
            <YAxis
              axisLine={false}
              dataKey="course"
              tickLine={false}
              tickMargin={10}
              type="category"
              width={100}
              tick={{ fill: 'var(--ink-muted)' }}
            />
            <Bar dataKey="avgScore" shape={<PerformanceHighlightBar />} />
          </BarChart>
        </ChartContainer>
      )}
    </div>
  );
}
