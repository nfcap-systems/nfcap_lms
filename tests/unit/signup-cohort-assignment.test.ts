import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { setActiveCohort } from '@/lib/actions/cohorts';
import { assignLearnerToActiveCohortIfAny } from '@/lib/assign-active-cohort';
import { mockAuthUser } from '../setup/auth-mock';
import { createCohort, addCohortMember, fakeUserId } from '../setup/fixtures';
import { runBackfill } from '../../scripts/backfill-active-cohort';

describe('assignLearnerToActiveCohortIfAny', () => {
  it('assigns the learner to whichever cohort is active', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const cohort = await createCohort();
    await setActiveCohort(cohort.id);
    const learnerId = fakeUserId();

    await assignLearnerToActiveCohortIfAny(learnerId);

    const membership = await prisma.cohortMembership.findUnique({
      where: { cohortId_learnerId: { cohortId: cohort.id, learnerId } },
    });
    expect(membership).not.toBeNull();
  });

  it('is a no-op when no cohort is active', async () => {
    const learnerId = fakeUserId();
    await assignLearnerToActiveCohortIfAny(learnerId);
    const count = await prisma.cohortMembership.count({ where: { learnerId } });
    expect(count).toBe(0);
  });
});

describe('backfill-active-cohort script', () => {
  it('does not move a learner already in a different cohort into the active one', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const originalCohort = await createCohort();
    const activeCohort = await createCohort();
    await setActiveCohort(activeCohort.id);
    const learnerId = fakeUserId();
    await addCohortMember(originalCohort.id, learnerId);

    await runBackfill({ learnerIds: [learnerId] });

    const memberships = await prisma.cohortMembership.findMany({ where: { learnerId } });
    expect(memberships).toHaveLength(1);
    expect(memberships[0].cohortId).toBe(originalCohort.id);
  });

  it('assigns a cohortless learner into the active cohort', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const activeCohort = await createCohort();
    await setActiveCohort(activeCohort.id);
    const learnerId = fakeUserId();

    const count = await runBackfill({ learnerIds: [learnerId] });

    expect(count).toBe(1);
    const membership = await prisma.cohortMembership.findUnique({
      where: { cohortId_learnerId: { cohortId: activeCohort.id, learnerId } },
    });
    expect(membership).not.toBeNull();
  });
});
