import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { prisma } from '../src/lib/prisma';
import { getActiveCohortId } from '../src/lib/data/cohorts';
import { assignLearnerToActiveCohortIfAny } from '../src/lib/assign-active-cohort';

// One-time backfill for learners who registered before Cohort.isActive existed (or while no
// cohort was active). Every new registration auto-assigns itself going forward
// (assignLearnerToActiveCohortIfAny, called from signup()) -- this just catches up anyone
// already cohortless. Usage: npx tsx scripts/backfill-active-cohort.ts

async function listLearnerIds(): Promise<string[]> {
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data, error } = await admin.auth.admin.listUsers();
  if (error) throw error;
  return data.users.filter((u) => u.app_metadata?.role === 'LEARNER').map((u) => u.id);
}

/** Assigns every learner in `opts.learnerIds` (or every real LEARNER, if omitted) who has no
 * CohortMembership row at all into the active cohort. Leaves anyone already in any cohort
 * untouched. Returns how many were newly assigned. */
export async function runBackfill(opts?: { learnerIds?: string[] }): Promise<number> {
  const activeCohortId = await getActiveCohortId();
  if (!activeCohortId) {
    console.log('No cohort is currently active -- nothing to backfill.');
    return 0;
  }

  const learnerIds = opts?.learnerIds ?? (await listLearnerIds());
  if (learnerIds.length === 0) return 0;

  const existing = await prisma.cohortMembership.findMany({
    where: { learnerId: { in: learnerIds } },
    select: { learnerId: true },
  });
  const alreadyCohorted = new Set(existing.map((m) => m.learnerId));
  const cohortlessIds = learnerIds.filter((id) => !alreadyCohorted.has(id));

  for (const learnerId of cohortlessIds) {
    await assignLearnerToActiveCohortIfAny(learnerId);
  }
  return cohortlessIds.length;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  runBackfill()
    .then((count) => {
      console.log(`Assigned ${count} previously cohortless learner(s) to the active cohort.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
