import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { setActiveCohort } from '@/lib/actions/cohorts';
import { getActiveCohortId } from '@/lib/data/cohorts';
import { mockAuthUser } from '../setup/auth-mock';
import { createCohort, fakeUserId } from '../setup/fixtures';

describe('setActiveCohort', () => {
  it('leaves exactly one cohort active, swapping atomically', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const a = await createCohort();
    const b = await createCohort();

    await setActiveCohort(a.id);
    expect(await getActiveCohortId()).toBe(a.id);

    await setActiveCohort(b.id);
    const refreshedA = await prisma.cohort.findUniqueOrThrow({ where: { id: a.id } });
    expect(refreshedA.isActive).toBe(false);
    expect(await getActiveCohortId()).toBe(b.id);
  });

  it('returns null when no cohort is active', async () => {
    await createCohort();
    expect(await getActiveCohortId()).toBeNull();
  });
});
