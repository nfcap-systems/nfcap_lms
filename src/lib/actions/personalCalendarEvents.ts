'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requireUser } from './guard';

export type ActionResult = { ok: true } | { ok: false; error: string };

/** Learner-owned create/update/delete for `PersonalCalendarEvent` — the one Learner Calendar
 * source a learner can write to (docs/plans/learner-calendar-kickoff.md). Every action takes the
 * current authenticated user as `learnerId` directly (never from the client) and update/delete
 * additionally filter `WHERE learnerId = currentUser`, so one learner can never touch another's
 * row. */
export async function createPersonalCalendarEvent(input: {
  title: string;
  startsAt: string;
  endsAt: string | null;
  notes: string | null;
}): Promise<ActionResult> {
  const user = await requireUser();
  if (!input.title.trim()) return { ok: false, error: 'Title is required.' };
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, error: 'Start time is required.' };
  const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if (endsAt && Number.isNaN(endsAt.getTime())) {
    return { ok: false, error: 'End time is invalid.' };
  }
  if (endsAt && endsAt < startsAt) {
    return { ok: false, error: 'End time must be after the start time.' };
  }

  await prisma.personalCalendarEvent.create({
    data: { learnerId: user.id, title: input.title, startsAt, endsAt, notes: input.notes },
  });
  revalidatePath('/learner/calendar');
  return { ok: true };
}

export async function updatePersonalCalendarEvent(
  id: string,
  input: { title: string; startsAt: string; endsAt: string | null; notes: string | null },
): Promise<ActionResult> {
  const user = await requireUser();
  if (!input.title.trim()) return { ok: false, error: 'Title is required.' };
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, error: 'Start time is required.' };
  const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if (endsAt && Number.isNaN(endsAt.getTime())) {
    return { ok: false, error: 'End time is invalid.' };
  }
  if (endsAt && endsAt < startsAt) {
    return { ok: false, error: 'End time must be after the start time.' };
  }

  const { count } = await prisma.personalCalendarEvent.updateMany({
    where: { id, learnerId: user.id },
    data: { title: input.title, startsAt, endsAt, notes: input.notes },
  });
  if (count === 0) return { ok: false, error: 'Event not found.' };
  revalidatePath('/learner/calendar');
  return { ok: true };
}

export async function deletePersonalCalendarEvent(id: string): Promise<ActionResult> {
  const user = await requireUser();
  const { count } = await prisma.personalCalendarEvent.deleteMany({
    where: { id, learnerId: user.id },
  });
  if (count === 0) return { ok: false, error: 'Event not found.' };
  revalidatePath('/learner/calendar');
  return { ok: true };
}
