import { prisma } from '@/lib/prisma';
import { getActiveCohortId } from '@/lib/data/cohorts';

/** Called from signup() for the brand-new learner themselves (no session/role exists to check
 * yet) and from scripts/backfill-active-cohort.ts for existing cohortless learners. A no-op when
 * no cohort is currently active -- a visible gap for Admin to fix, not a silent dead end. */
export async function assignLearnerToActiveCohortIfAny(learnerId: string): Promise<void> {
  const activeCohortId = await getActiveCohortId();
  if (!activeCohortId) return;
  await prisma.cohortMembership.upsert({
    where: { cohortId_learnerId: { cohortId: activeCohortId, learnerId } },
    update: {},
    create: { cohortId: activeCohortId, learnerId },
  });
}
