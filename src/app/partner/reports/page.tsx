import { requirePartnerStaff } from '@/lib/actions/guard';
import { getWioaReportingSummary } from '@/lib/data/wioa';
import { WioaReportsRealtimeView } from '@/components/wioa/WioaReportsRealtimeView';

export default async function PartnerReportsPage() {
  const user = await requirePartnerStaff();
  const summary = await getWioaReportingSummary(
    { userId: user.id, role: 'PARTNER_STAFF' },
    { assignedPartnerStaffId: user.id },
  );

  return <WioaReportsRealtimeView userId={user.id} initialSummary={summary} basePath="/partner" />;
}
