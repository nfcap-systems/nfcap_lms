'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { isValidThumbnail } from '@/lib/course-thumbnails';
import { requireAdmin } from './guard';

export async function setCourseThumbnail(
  slug: string,
  value: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();
  if (value !== null && !isValidThumbnail(value)) {
    return { ok: false, error: 'That thumbnail is not available.' };
  }
  await prisma.course.update({ where: { slug }, data: { thumbnail: value } });
  revalidatePath('/admin/courses', 'layout');
  revalidatePath('/learner', 'layout');
  return { ok: true };
}
