import { revalidatePath } from 'next/cache';
import { withRlsContext } from '@/lib/db/rls';

// Not a 'use server' file on purpose: callers (roles.ts, users.ts) have already checked for admin.

/** Clears a Partner Staff account's open case assignments — called when they lose the
 * PARTNER_STAFF role (`updateUserRole`, src/lib/actions/roles.ts) or get deactivated
 * (`setUserActive`, src/lib/actions/users.ts). Neither of those actions used to touch WioaCase at
 * all, so a case stayed "Assigned to [someone who can no longer act on it]" indefinitely with
 * nothing surfacing that to the Coordinator. Returns the count so the caller can fold it into its
 * own audit-log entry rather than this writing a second, separate one. `actingAdminId` is the
 * admin making the role/status change, not the Partner Staff account being unassigned — same
 * convention as `assignWioaCasePartnerStaff` passing the real caller into `withRlsContext`. */
export async function unassignPartnerStaffCases(
  actingAdminId: string,
  partnerStaffId: string,
): Promise<number> {
  const { count } = await withRlsContext({ userId: actingAdminId, role: 'ADMIN' }, (tx) =>
    tx.wioaCase.updateMany({
      where: { assignedPartnerStaffId: partnerStaffId },
      data: { assignedPartnerStaffId: null },
    }),
  );
  if (count > 0) {
    revalidatePath('/coordinator');
    revalidatePath('/partner');
  }
  return count;
}
