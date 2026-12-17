'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { getRole } from '@/lib/supabase/server';
import {
  InvalidLessonFileError,
  deleteLessonFile,
  getLessonFileSignedUrl,
  uploadLessonFile,
} from '@/lib/supabase/lesson-storage';
import { requireAdmin, requireUser } from './guard';

export type LessonFileInfo = { id: string; name: string; size: number };

function revalidate(courseSlug: string) {
  revalidatePath(`/admin/courses/${courseSlug}/edit`);
  revalidatePath(`/learner/courses/${courseSlug}`);
}

/** Attaches a file to a lesson. Acts immediately; it is not part of the lesson autosave. */
export async function addLessonFile(
  courseSlug: string,
  lessonId: string,
  formData: FormData,
): Promise<{ ok: true; file: LessonFileInfo } | { ok: false; error: string }> {
  await requireAdmin();
  const file = formData.get('file');
  if (!(file instanceof File)) return { ok: false, error: 'Choose a file to attach.' };
  const lesson = await prisma.lesson.findFirst({
    where: { id: lessonId, section: { course: { slug: courseSlug } } },
    select: { id: true },
  });
  if (!lesson) return { ok: false, error: 'This lesson no longer exists.' };

  const path = `${lessonId}/${randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
  let mimeType: string;
  try {
    mimeType = await uploadLessonFile(path, file);
  } catch (err) {
    if (err instanceof InvalidLessonFileError) return { ok: false, error: err.message };
    throw err;
  }
  const last = await prisma.lessonFile.aggregate({ where: { lessonId }, _max: { order: true } });
  const row = await prisma.lessonFile.create({
    data: {
      lessonId,
      name: file.name,
      path,
      size: file.size,
      mimeType,
      order: (last._max.order ?? -1) + 1,
    },
  });
  revalidate(courseSlug);
  return { ok: true, file: { id: row.id, name: row.name, size: row.size } };
}

export async function removeLessonFile(
  courseSlug: string,
  fileId: string,
): Promise<{ ok: boolean }> {
  await requireAdmin();
  const row = await prisma.lessonFile.findFirst({
    where: { id: fileId, lesson: { section: { course: { slug: courseSlug } } } },
    select: { id: true, path: true },
  });
  if (!row) return { ok: false };
  await prisma.lessonFile.delete({ where: { id: row.id } });
  await deleteLessonFile(row.path).catch(() => {}); // shortcut: a failed storage delete leaves an orphan object, harmless
  revalidate(courseSlug);
  return { ok: true };
}

/** Signed download URL. Same access rule as `getOrCreateEnrollment` (progress.ts): published, and
 * a RESTRICTED course needs a CourseUnlock. Admins always pass. */
export async function getLessonFileUrl(fileId: string): Promise<string> {
  const user = await requireUser();
  const file = await prisma.lessonFile.findUnique({
    where: { id: fileId },
    select: {
      path: true,
      lesson: {
        select: {
          section: {
            select: { course: { select: { id: true, isPublished: true, access: true } } },
          },
        },
      },
    },
  });
  // SAFE-THROW: one-off fetch from a click handler, genuine access control.
  if (!file) throw new Error('File not found.');
  if (getRole(user) !== 'ADMIN') {
    const course = file.lesson.section.course;
    if (!course.isPublished) throw new Error('This course is not available right now.');
    if (course.access === 'RESTRICTED') {
      const unlock = await prisma.courseUnlock.findUnique({
        where: { learnerId_courseId: { learnerId: user.id, courseId: course.id } },
      });
      if (!unlock) throw new Error('This course is restricted and has not been unlocked for you.');
    }
  }
  return getLessonFileSignedUrl(file.path);
}
