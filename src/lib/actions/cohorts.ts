'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireAdmin, requireUser } from './guard';
import { logAuditEvent } from './audit';
import { getActiveCohortId } from '@/lib/data/cohorts';

/** Cohorts & Deadlines (docs/build/LAYER1_DATA_MODEL_DESIGN.md) — admin-authoring actions here are
 * admin-only, same shape as curriculum.ts's authoring actions. UI: `src/app/admin/cohorts/CohortsView.tsx`
 * (admin side) and `acknowledgeCohortDeadline` below, called from the learner's Home (any
 * signed-in user, scoped to their own receipt). */

export async function createCohort(params: {
  name: string;
  pathwayId?: string | null;
  startDate: Date;
  endDate?: Date | null;
}): Promise<string> {
  const admin = await requireAdmin();
  const cohort = await prisma.cohort.create({
    data: {
      name: params.name,
      pathwayId: params.pathwayId ?? null,
      startDate: params.startDate,
      endDate: params.endDate ?? null,
    },
  });
  await logAuditEvent({
    actor: admin,
    action: 'CREATE_COHORT',
    targetType: 'Cohort',
    targetId: cohort.id,
    metadata: { name: params.name },
  });
  revalidatePath('/admin');
  return cohort.id;
}

/** Exactly one Cohort is active at a time. Registration (`assignLearnerToActiveCohortIfAny`,
 * src/lib/actions/cohorts.ts) assigns new learners into whichever cohort this points at. */
export async function setActiveCohort(cohortId: string): Promise<void> {
  const admin = await requireAdmin();
  await prisma.$transaction([
    prisma.cohort.updateMany({ where: { isActive: true }, data: { isActive: false } }),
    prisma.cohort.update({ where: { id: cohortId }, data: { isActive: true } }),
  ]);
  await logAuditEvent({
    actor: admin,
    action: 'SET_ACTIVE_COHORT',
    targetType: 'Cohort',
    targetId: cohortId,
  });
  revalidatePath('/admin');
}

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

export async function updateCohort(
  cohortId: string,
  params: { name?: string; startDate?: Date; endDate?: Date | null },
): Promise<void> {
  const admin = await requireAdmin();
  await prisma.cohort.update({ where: { id: cohortId }, data: params });
  await logAuditEvent({
    actor: admin,
    action: 'UPDATE_COHORT',
    targetType: 'Cohort',
    targetId: cohortId,
    metadata: params,
  });
  revalidatePath('/admin');
}

export async function deleteCohort(cohortId: string): Promise<void> {
  const admin = await requireAdmin();
  await prisma.cohort.delete({ where: { id: cohortId } });
  await logAuditEvent({
    actor: admin,
    action: 'DELETE_COHORT',
    targetType: 'Cohort',
    targetId: cohortId,
  });
  revalidatePath('/admin');
}

export async function addCohortDeadline(
  cohortId: string,
  label: string,
  dueDate: Date,
  kind: 'ORIENTATION' | 'GENERAL' = 'GENERAL',
): Promise<void> {
  const admin = await requireAdmin();
  await prisma.cohortDeadline.create({ data: { cohortId, label, dueDate, kind } });
  await logAuditEvent({
    actor: admin,
    action: 'ADD_COHORT_DEADLINE',
    targetType: 'Cohort',
    targetId: cohortId,
    metadata: { label, dueDate: dueDate.toISOString(), kind },
  });
  revalidatePath('/admin');
}

/** Idempotent — adding a learner already in the cohort is a no-op rather than a duplicate-key
 * error, matching getOrCreateEnrollment's upsert convention in progress.ts. */
export async function addLearnerToCohort(cohortId: string, learnerId: string): Promise<void> {
  const admin = await requireAdmin();
  await prisma.cohortMembership.upsert({
    where: { cohortId_learnerId: { cohortId, learnerId } },
    update: {},
    create: { cohortId, learnerId },
  });
  await logAuditEvent({
    actor: admin,
    action: 'ADD_COHORT_MEMBER',
    targetType: 'Cohort',
    targetId: cohortId,
    metadata: { learnerId },
  });
  revalidatePath('/admin');
  revalidatePath(`/admin/learners/${learnerId}`);
}

export async function removeLearnerFromCohort(cohortId: string, learnerId: string): Promise<void> {
  const admin = await requireAdmin();
  await prisma.cohortMembership.delete({
    where: { cohortId_learnerId: { cohortId, learnerId } },
  });
  await logAuditEvent({
    actor: admin,
    action: 'REMOVE_COHORT_MEMBER',
    targetType: 'Cohort',
    targetId: cohortId,
    metadata: { learnerId },
  });
  revalidatePath('/admin');
  revalidatePath(`/admin/learners/${learnerId}`);
}

/** Learner acknowledges one of their own cohort's deadlines — the previously-missing other half
 * of ADM13-Cohorts. Any signed-in user may call this (not admin-gated, unlike every other action
 * in this file); scoped to the caller's own receipt only, same shape as markAnnouncementRead.
 * Idempotent, same upsert pattern as every other ReadReceipt writer. */
export async function acknowledgeCohortDeadline(deadlineId: string): Promise<void> {
  const user = await requireUser();
  await prisma.readReceipt.upsert({
    where: {
      userId_subjectType_subjectId: {
        userId: user.id,
        subjectType: 'COHORT_DEADLINE',
        subjectId: deadlineId,
      },
    },
    update: {},
    create: { userId: user.id, subjectType: 'COHORT_DEADLINE', subjectId: deadlineId },
  });
  revalidatePath('/learner');
}

/** Every UI surface (the Enrollment tab's assignment select, the Cohorts page's add-learner
 * picker) treats "cohort" as a single field per learner, matching `CohortMembership`'s own
 * @@unique([cohortId, learnerId]) — but that constraint doesn't stop a learner holding rows in
 * two different cohorts at once, which `addLearnerToCohort` alone would do silently on a
 * reassignment. This is the one entry point both surfaces should call instead: it swaps
 * atomically, so a learner is never left in more than one cohort at a time. Pass `null` to
 * unassign. */
export async function setLearnerCohort(learnerId: string, cohortId: string | null): Promise<void> {
  const admin = await requireAdmin();
  await prisma.$transaction(async (tx) => {
    await tx.cohortMembership.deleteMany({ where: { learnerId } });
    if (cohortId) {
      await tx.cohortMembership.create({ data: { cohortId, learnerId } });
    }
  });
  await logAuditEvent({
    actor: admin,
    action: cohortId ? 'ADD_COHORT_MEMBER' : 'REMOVE_COHORT_MEMBER',
    targetType: 'Cohort',
    targetId: cohortId ?? 'none',
    metadata: { learnerId },
  });
  revalidatePath('/admin');
  revalidatePath(`/admin/learners/${learnerId}`);
}
