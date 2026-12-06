import { requireCoordinator } from '@/lib/actions/guard';
import { getWioaReportingSummary } from '@/lib/data/wioa';
import { WioaReportsRealtimeView } from '@/components/wioa/WioaReportsRealtimeView';

export default async function CoordinatorReportsPage() {
  const coordinator = await requireCoordinator();
  const summary = await getWioaReportingSummary(
    { userId: coordinator.id, role: 'WIOA_COORDINATOR' },
    { includeFunding: true },
  );

  return (
    <WioaReportsRealtimeView
      userId={coordinator.id}
      initialSummary={summary}
      basePath="/coordinator"
    />
  );
}
