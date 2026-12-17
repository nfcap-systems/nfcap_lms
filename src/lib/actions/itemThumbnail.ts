'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { createAdminClient } from '@/lib/supabase/admin';
import { THUMBNAIL_BUCKET, isValidThumbnail } from '@/lib/course-thumbnails';
import { requireAdmin } from './guard';

type Result = { ok: true } | { ok: false; error: string };

const MAX_BYTES = 2 * 1024 * 1024;
const isPng = (b: Buffer) =>
  b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const isJpg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

let bucketEnsured = false;

/** Uploads a PNG/JPG to the public thumbnail bucket and returns its stored key ("u:<file>"),
 * ready for set*Thumbnail. Works for any thumbnail; the key is only attached by a later save. */
export async function uploadThumbnailImage(
  formData: FormData,
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  await requireAdmin();
  const file = formData.get('file');
  if (!(file instanceof File)) return { ok: false, error: 'Choose an image.' };
  if (file.size > MAX_BYTES) return { ok: false, error: 'Image is too large (max 2MB).' };
  const buffer = Buffer.from(await file.arrayBuffer());
  const ext = isPng(buffer) ? 'png' : isJpg(buffer) ? 'jpg' : null;
  if (!ext) return { ok: false, error: 'Use a PNG or JPG image.' };

  const supabase = createAdminClient();
  if (!bucketEnsured) {
    const { error } = await supabase.storage.createBucket(THUMBNAIL_BUCKET, { public: true });
    if (error && !/already exists/i.test(error.message)) throw error;
    bucketEnsured = true;
  }
  const name = `${randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(THUMBNAIL_BUCKET)
    .upload(name, buffer, { contentType: ext === 'png' ? 'image/png' : 'image/jpeg' });
  if (error) throw error;
  return { ok: true, value: `u:${name}` };
}

/** Sets or clears a lesson's thumbnail. Acts immediately, outside the lesson autosave.
 * shortcut: a replaced/removed uploaded image stays in the bucket (harmless orphan), clean up in a sweep. */
export async function setLessonThumbnail(
  courseSlug: string,
  lessonId: string,
  value: string | null,
): Promise<Result> {
  await requireAdmin();
  if (value !== null && !isValidThumbnail(value)) {
    return { ok: false, error: 'That thumbnail is not available.' };
  }
  const { count } = await prisma.lesson.updateMany({
    where: { id: lessonId, section: { course: { slug: courseSlug } } },
    data: { thumbnail: value },
  });
  if (count === 0) return { ok: false, error: 'This lesson no longer exists.' };
  revalidatePath(`/admin/courses/${courseSlug}/edit`);
  revalidatePath(`/learner/courses/${courseSlug}`);
  return { ok: true };
}
