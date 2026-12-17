import { createAdminClient } from './admin';

/** Private bucket for files an admin attaches to a lesson. Same pattern as `evidence-storage.ts`:
 * server-only, access is checked in the server actions (src/lib/actions/lesson-files.ts), not by
 * Storage policies. */
const LESSON_BUCKET = 'lesson-files';
export const MAX_LESSON_FILE_BYTES = 10 * 1024 * 1024; // 10MB

/** Allowed types by declared MIME, each checked against the real magic bytes. */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 4).toString('latin1') === '%PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) =>
    b[0] === 0x50 && b[1] === 0x4b,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) =>
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
};

export class InvalidLessonFileError extends Error {}

/** Declared MIME for a file, falling back to its extension (browsers often send '' for .docx). */
export function lessonFileMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split('.').pop();
  return (
    {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }[ext ?? ''] ?? ''
  );
}

let bucketEnsured = false;
async function ensureBucket(): Promise<void> {
  if (bucketEnsured) return;
  const { error } = await createAdminClient().storage.createBucket(LESSON_BUCKET, {
    public: false,
  });
  if (error && !/already exists/i.test(error.message)) throw error;
  bucketEnsured = true;
}

/** Validates, then uploads. Returns the mime type that was stored. */
export async function uploadLessonFile(path: string, file: File): Promise<string> {
  if (file.size > MAX_LESSON_FILE_BYTES) {
    throw new InvalidLessonFileError('File is too large (max 10MB).');
  }
  const mime = lessonFileMime(file);
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!SIGNATURES[mime]?.(buffer)) {
    throw new InvalidLessonFileError(
      'Unsupported file type. Attach a PDF, Word (.docx), JPG or PNG.',
    );
  }
  await ensureBucket();
  const { error } = await createAdminClient()
    .storage.from(LESSON_BUCKET)
    .upload(path, buffer, { contentType: mime, upsert: true });
  if (error) throw error;
  return mime;
}

export async function deleteLessonFile(path: string): Promise<void> {
  await ensureBucket();
  const { error } = await createAdminClient().storage.from(LESSON_BUCKET).remove([path]);
  if (error) throw error;
}

/** Short-lived signed URL — never a public URL. */
export async function getLessonFileSignedUrl(path: string): Promise<string> {
  await ensureBucket();
  const { data, error } = await createAdminClient()
    .storage.from(LESSON_BUCKET)
    .createSignedUrl(path, 60 * 5);
  if (error || !data) throw error ?? new Error('Failed to sign lesson file URL.');
  return data.signedUrl;
}
