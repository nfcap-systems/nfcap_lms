'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import type { CohortOption } from '@/lib/data/cohorts';
import type {
  AtRiskLearner,
  BehindOnHoursLearner,
  CohortTrendPoint,
  TimeLoggedRow,
  TimeToComplete,
} from '@/lib/data/reporting';
import { Card, CardContent } from '@/components/admin-ui/card';
import { Badge } from '@/components/admin-ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/admin-ui/table';
import { formatTimeSpent } from '@/lib/format-time-spent';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/admin-ui/chart';

const trendChartConfig = {
  avgCompletionPercent: { label: 'Avg. completion', color: 'var(--chart-1)' },
} satisfies ChartConfig;

type CohortReport = {
  cohort: CohortOption;
  trend: CohortTrendPoint[];
  timeToComplete: TimeToComplete;
  atRisk: AtRiskLearner[];
  behindOnHours: BehindOnHoursLearner[];
  timeLogged: TimeLoggedRow[];
};

type SortKey = 'name' | 'spent' | 'percent' | 'last';

const DAY_MS = 24 * 60 * 60 * 1000;

function lastActiveLabel(at: number | null, now: number) {
  if (at === null) return '—';
  const days = Math.floor((now - at) / DAY_MS);
  return days <= 0 ? 'Today' : `${days}d ago`;
}

function TimeLoggedCard({ report }: { report: CohortReport }) {
  const [now] = useState(() => Date.now());
  const [course, setCourse] = useState('all');
  const [sort, setSort] = useState<SortKey>('percent');
  const courses = [...new Map(report.timeLogged.map((r) => [r.courseSlug, r.courseTitle]))];
  const behind = new Set(report.behindOnHours.map((b) => `${b.id}:${b.courseTitle}`));
  const percent = (r: TimeLoggedRow) => (r.targetSeconds ? r.spentSeconds / r.targetSeconds : 0);
  const rows = report.timeLogged
    .filter((r) => course === 'all' || r.courseSlug === course)
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'spent'
          ? b.spentSeconds - a.spentSeconds
          : sort === 'last'
            ? (a.lastActiveAt ?? 0) - (b.lastActiveAt ?? 0)
            : percent(a) - percent(b),
    );
  const head = (key: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => setSort(key)}
      className={sort === key ? 'font-semibold text-foreground' : undefined}
    >
      {label}
      {sort === key ? ' ↑' : ''}
    </button>
  );
  return (
    <Card>
      <CardContent className="py-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-foreground">Time logged</div>
            <div className="text-xs text-muted-foreground">
              Classroom time each trainee has logged against the course&apos;s planned time. Click a
              column to sort; least progress first by default.
            </div>
          </div>
          <Select value={course} onValueChange={setCourse}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All courses</SelectItem>
              {courses.map(([slug, title]) => (
                <SelectItem key={slug} value={slug}>
                  {title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No enrollments to report on.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{head('name', 'Trainee')}</TableHead>
                <TableHead>Course</TableHead>
                <TableHead>{head('spent', 'Time logged')}</TableHead>
                <TableHead>{head('percent', 'Of planned')}</TableHead>
                <TableHead>Hands-on</TableHead>
                <TableHead>{head('last', 'Last active')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={`${r.learnerId}:${r.courseSlug}`}>
                  <TableCell>
                    <Link href={`/admin/learners/${r.learnerId}`} className="hover:underline">
                      {r.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.courseTitle}</TableCell>
                  <TableCell>
                    {formatTimeSpent(r.spentSeconds)} of {formatTimeSpent(r.targetSeconds)}
                  </TableCell>
                  <TableCell>{Math.round(percent(r) * 100)}%</TableCell>
                  <TableCell>
                    {r.handsOnTargetSeconds === 0
                      ? '—'
                      : `${formatTimeSpent(r.handsOnSeconds)} of ${formatTimeSpent(r.handsOnTargetSeconds)}`}
                  </TableCell>
                  <TableCell>{lastActiveLabel(r.lastActiveAt, now)}</TableCell>
                  <TableCell>
                    {behind.has(`${r.learnerId}:${r.courseTitle}`) && (
                      <Badge variant="outline">Behind on weekly hours</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function AnalyticsView({ byCohort }: { byCohort: CohortReport[] }) {
  const [cohortId, setCohortId] = useState(byCohort[0].cohort.id);
  const report = byCohort.find((r) => r.cohort.id === cohortId) ?? byCohort[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="pagehdr">
        <div>
          <h1>Analytics</h1>
          <p>Completion trends, time to complete, and trainees falling behind, by cohort.</p>
        </div>
        <Select value={cohortId} onValueChange={setCohortId}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {byCohort.map((r) => (
              <SelectItem key={r.cohort.id} value={r.cohort.id}>
                {r.cohort.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <Card style={{ flex: '1 1 160px' }}>
          <CardContent className="py-4">
            <div className="text-xs text-muted-foreground">Avg. time to complete</div>
            <div className="text-2xl font-semibold text-foreground">
              {report.timeToComplete.avgDays === null ? '—' : `${report.timeToComplete.avgDays}d`}
            </div>
            <div className="text-xs text-muted-foreground">
              {report.timeToComplete.completedCount} completed course
              {report.timeToComplete.completedCount === 1 ? '' : 's'}
            </div>
          </CardContent>
        </Card>
        <Card style={{ flex: '1 1 160px' }}>
          <CardContent className="py-4">
            <div className="text-xs text-muted-foreground">Falling behind</div>
            <div className="text-2xl font-semibold text-foreground">{report.atRisk.length}</div>
            <div className="text-xs text-muted-foreground">
              trainee{report.atRisk.length === 1 ? '' : 's'} flagged in this cohort
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="py-4">
          <div className="mb-2 text-sm font-semibold text-foreground">
            Completion trend — {report.cohort.name}
          </div>
          <ChartContainer config={trendChartConfig} className="h-55 w-full">
            <LineChart data={report.trend} margin={{ left: 0, right: 0, top: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--nfcap-border)" />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                tickMargin={10}
                tick={{ fill: 'var(--ink-muted)' }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                domain={[0, 100]}
                tick={{ fill: 'var(--ink-muted)' }}
              />
              <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
              <Line
                type="monotone"
                dataKey="avgCompletionPercent"
                stroke="var(--color-avgCompletionPercent)"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <TimeLoggedCard key={report.cohort.id} report={report} />

      <Card>
        <CardContent className="py-4">
          <div className="mb-2 text-sm font-semibold text-foreground">Trainees falling behind</div>
          {report.atRisk.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No one in this cohort is flagged as falling behind.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {report.atRisk.map((learner) => (
                <div
                  key={learner.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 0',
                    borderBottom: '1px solid var(--nfcap-border)',
                  }}
                >
                  <div>
                    <div className="text-sm text-foreground">{learner.name}</div>
                    <div className="text-xs text-muted-foreground">{learner.email}</div>
                  </div>
                  <Badge variant="outline">
                    {learner.daysSinceActivity === null
                      ? 'No activity yet'
                      : `${learner.daysSinceActivity}d since last activity`}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="py-4">
          <div className="mb-1 flex items-baseline justify-between">
            <div className="text-sm font-semibold text-foreground">Behind on weekly hours</div>
            <div className="text-xs text-muted-foreground">
              Below their planned classroom/hands-on hours for this week
            </div>
          </div>
          {report.behindOnHours.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No one in this cohort is behind on weekly hours.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {report.behindOnHours.map((learner) => (
                <div
                  key={`${learner.id}:${learner.courseTitle}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 0',
                    borderBottom: '1px solid var(--nfcap-border)',
                  }}
                >
                  <div>
                    <div className="text-sm text-foreground">{learner.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {learner.email} · {learner.courseTitle}
                    </div>
                  </div>
                  <Badge variant="outline">
                    Week {learner.weekNumber} —{' '}
                    {!learner.classroomMet && !learner.handsOnMet
                      ? 'classroom & hands-on behind'
                      : !learner.classroomMet
                        ? 'classroom hours behind'
                        : 'hands-on hours behind'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
