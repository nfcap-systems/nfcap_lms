'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { getAttendanceRoster } from '@/lib/data/attendance';
import { getCourseBySlug } from '@/lib/data/courses';
import { logAuditEvent } from './audit';
import { requireAdmin } from './guard';

export type SaveAttendanceResult =
  { ok: true; marked: number; unmarked: number } | { ok: false; error: string };

/** Roll call for one hands-on lesson across a cohort: after this call, exactly the learners in
 * `presentIds` are marked. Marking gives the same credit as the per-learner button
 * (markHandsOnAttendance in progress.ts: the lesson's full planned hands-on minutes); unticking a
 * previously marked learner reverses it. Rows that don't change are left alone so their original
 * marker and time are kept. Returns a result rather than throwing (CLAUDE.md error convention). */
export async function saveHandsOnAttendance(
  courseSlug: string,
  cohortId: string,
  lessonId: string,
  presentIds: string[],
): Promise<SaveAttendanceResult> {
  const admin = await requireAdmin();

  const course = await getCourseBySlug(courseSlug);
  const lesson = course?.sections.flatMap((s) => s.lessons).find((l) => l.id === lessonId);
  if (!lesson || lesson.handsOnMinutes === 0) {
    return { ok: false, error: 'This lesson has no hands-on component.' };
  }

  const roster = await getAttendanceRoster(cohortId, courseSlug);
  if (!roster.lessons.find((l) => l.lessonId === lessonId)?.eligible) {
    return { ok: false, error: "This lesson's hands-on session hasn't happened yet." };
  }

  const present = new Set(presentIds);
  const enrollments = await prisma.enrollment.findMany({
    where: { learnerId: { in: roster.learners.map((l) => l.id) }, course: { slug: courseSlug } },
    select: { id: true, learnerId: true },
  });

  const now = new Date();
  const writes = [];
  let marked = 0;
  let unmarked = 0;
  for (const e of enrollments) {
    const isMarked = `${e.learnerId}:${lessonId}` in roster.marked;
    const wants = present.has(e.learnerId);
    if (wants && !isMarked) {
      marked += 1;
      const data = {
        handsOnSeconds: lesson.handsOnMinutes * 60,
        handsOnMarkedByAdminId: admin.id,
        handsOnMarkedAt: now,
      };
      writes.push(
        prisma.lessonTimeSpent.upsert({
          where: { enrollmentId_lessonId: { enrollmentId: e.id, lessonId } },
          update: data,
          create: { enrollmentId: e.id, lessonId, ...data },
        }),
      );
    } else if (!wants && isMarked) {
      unmarked += 1;
      writes.push(
        prisma.lessonTimeSpent.updateMany({
          where: { enrollmentId: e.id, lessonId },
          data: { handsOnSeconds: 0, handsOnMarkedByAdminId: null, handsOnMarkedAt: null },
        }),
      );
    }
  }

  try {
    if (writes.length > 0) await prisma.$transaction(writes);
    await logAuditEvent({
      actor: admin,
      action: 'SAVE_HANDS_ON_ATTENDANCE',
      targetType: 'Lesson',
      targetId: lessonId,
      metadata: { cohortId, courseSlug, marked, unmarked },
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not save attendance.',
    };
  }
  revalidatePath('/admin/attendance');
  revalidatePath('/admin/learners', 'layout');
  revalidatePath(`/learner/courses/${courseSlug}`);
  return { ok: true, marked, unmarked };
}
