'use server';

import { revalidatePath } from 'next/cache';
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from './guard';

export type ActionResult = { ok: true } | { ok: false; error: string };

const ONE_WEEK_MS = 1000 * 60 * 60 * 24 * 7;

/** Admin-only create for a Learner Calendar `CourseSession` (docs/plans/learner-calendar-kickoff.md,
 * "Decisions locked": Admin only, virtual classes only in v1). Rejects `IN_PERSON_CLASS` at this
 * layer, not just in the UI, so the dormant schema field can't be reached through a stray call.
 * Returns `{ ok, error }` per CLAUDE.md's error-handling convention — this is called from
 * `CurriculumBuilderView`, a page whose component tree already varies with course data. */
export async function createCourseSession(input: {
  courseSlug: string;
  cohortId: string | null;
  type: 'VIRTUAL_CLASS' | 'IN_PERSON_CLASS';
  title: string;
  startsAt: string;
  durationMinutes: number;
  timezone: string;
  meetingLink: string;
  repeatWeeks: number | null;
}): Promise<ActionResult> {
  const user = await requireAdmin();

  if (input.type !== 'VIRTUAL_CLASS') {
    return { ok: false, error: 'Only virtual classes can be scheduled in this version.' };
  }
  if (!input.title.trim()) return { ok: false, error: 'Title is required.' };
  if (!input.timezone.trim()) return { ok: false, error: 'Timezone is required.' };
  if (!input.meetingLink.trim()) return { ok: false, error: 'Meeting link is required.' };
  if (!input.durationMinutes || input.durationMinutes <= 0) {
    return { ok: false, error: 'Duration must be greater than 0 minutes.' };
  }

  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) {
    return { ok: false, error: 'Date and time are required.' };
  }
  if (startsAt.getTime() < Date.now()) {
    return { ok: false, error: 'Cannot schedule a session in the past.' };
  }

  const repeatWeeks =
    input.repeatWeeks && input.repeatWeeks > 1 ? Math.min(input.repeatWeeks, 52) : 1;
  const recurrenceGroupId = repeatWeeks > 1 ? randomUUID() : null;

  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: input.courseSlug },
    select: { id: true },
  });

  await prisma.courseSession.createMany({
    data: Array.from({ length: repeatWeeks }, (_, i) => ({
      courseId: course.id,
      cohortId: input.cohortId,
      type: 'VIRTUAL_CLASS' as const,
      title: input.title,
      startsAt: new Date(startsAt.getTime() + i * ONE_WEEK_MS),
      endsAt: new Date(startsAt.getTime() + i * ONE_WEEK_MS + input.durationMinutes * 60_000),
      timezone: input.timezone,
      meetingLink: input.meetingLink,
      recurrenceGroupId,
      createdBy: user.id,
    })),
  });

  revalidatePath(`/admin/courses/${input.courseSlug}/edit`);
  return { ok: true };
}

/** Admin-only cancel (soft: `canceledAt`, not a delete — keeps the row for anyone who already saw
 * a reminder for it) for one `CourseSession` occurrence. Canceling a repeating series is done one
 * occurrence at a time in v1, per the plan's scope decision. */
export async function cancelCourseSession(
  sessionId: string,
  courseSlug: string,
): Promise<ActionResult> {
  await requireAdmin();
  await prisma.courseSession.update({
    where: { id: sessionId },
    data: { canceledAt: new Date() },
  });
  revalidatePath(`/admin/courses/${courseSlug}/edit`);
  return { ok: true };
}
