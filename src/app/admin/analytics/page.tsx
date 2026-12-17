import { requireAdmin } from '@/lib/actions/guard';
import { getCohortOptions } from '@/lib/data/cohorts';
import {
  getAtRiskLearners,
  getBehindOnHoursLearners,
  getCohortCompletionTrend,
  getTimeLogged,
  getTimeToComplete,
} from '@/lib/data/reporting';
import { AdminPlaceholderScreen } from '@/components/admin-shell/AdminPlaceholderScreen';
import { AnalyticsView } from './AnalyticsView';

export default async function AdminAnalyticsPage() {
  await requireAdmin();
  const cohorts = await getCohortOptions();

  if (cohorts.length === 0) {
    return (
      <AdminPlaceholderScreen
        phase="Reporting"
        title="Analytics"
        description="No cohorts exist yet — cohort trends, time to complete, and at-risk flags need at least one cohort to report on."
      />
    );
  }

  // A reporting page over a bounded, small admin-managed list (cohorts), not a per-entity query
  // over the roster — each call below already batches internally across that cohort's members.
  const byCohort = await Promise.all(
    cohorts.map(async (cohort) => {
      const [trend, timeToComplete, atRisk, behindOnHours, timeLogged] = await Promise.all([
        getCohortCompletionTrend(cohort.id),
        getTimeToComplete(cohort.id),
        getAtRiskLearners(cohort.id),
        getBehindOnHoursLearners(cohort.id),
        getTimeLogged(cohort.id),
      ]);
      return { cohort, trend, timeToComplete, atRisk, behindOnHours, timeLogged };
    }),
  );

  return <AnalyticsView byCohort={byCohort} />;
}
