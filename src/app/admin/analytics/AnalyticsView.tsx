'use client';

import { useState } from 'react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import type { CohortOption } from '@/lib/data/cohorts';
import type {
  AtRiskLearner,
  BehindOnHoursLearner,
  CohortTrendPoint,
  TimeToComplete,
} from '@/lib/data/reporting';
import { Card, CardContent } from '@/components/admin-ui/card';
import { Badge } from '@/components/admin-ui/badge';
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
};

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
