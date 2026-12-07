import { requirePartnerStaff } from '@/lib/actions/guard';
import { fetchWioaRosterForPartner } from '@/lib/actions/wioa';
import { getActiveAnnouncementsForViewer } from '@/lib/data/announcements';
import { AnnouncementBanner } from '@/components/AnnouncementBanner';
import { PartnerRosterRealtimeView } from '@/components/wioa/PartnerRosterRealtimeView';

export default async function PartnerPage() {
  const user = await requirePartnerStaff();

  // D-7: spec §16's follow-up queue / cohort-pipeline / document-readiness, scoped to this
  // Partner Staff member's own cases. includeFunding stays false — R4 ("no funding amounts for
  // Partner Staff"), docs/MOCKUP-INDEX.md:805. `fetchWioaRosterForPartner` (src/lib/actions/wioa.ts)
  // owns the row-building logic now, reused as-is by the real-time refetch below — see
  // docs/plans/realtime-sync-architecture-kickoff.md's batch extension to list/roster pages.
  const [roster, announcements] = await Promise.all([
    fetchWioaRosterForPartner(),
    getActiveAnnouncementsForViewer(user.id, 'partner'),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="pagehdr">
        <div>
          <h1>My Cases</h1>
          <p>Your assigned trainees — progress, missing documents, and follow-up notes.</p>
        </div>
      </div>

      <AnnouncementBanner announcements={announcements} />

      <PartnerRosterRealtimeView userId={user.id} initialRoster={roster} />
    </div>
  );
}
