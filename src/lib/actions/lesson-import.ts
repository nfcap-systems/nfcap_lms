'use server';

import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { htmlToBlocks, textToBlocks, type ImportedBlock } from '@/lib/lesson-import';
import { requireAdmin } from './guard';

const MAX_BYTES = 10 * 1024 * 1024;
const fail = (error: string) => ({ ok: false as const, error });

/** Reads a .docx or .pdf and returns lesson blocks to insert. Nothing is stored. */
export async function importLessonFile(
  formData: FormData,
): Promise<{ ok: true; blocks: ImportedBlock[] } | { ok: false; error: string }> {
  await requireAdmin();
  const file = formData.get('file');
  if (!(file instanceof File)) return fail('Choose a file to import.');
  if (file.size > MAX_BYTES) return fail('File is too large (max 10MB).');

  const buffer = Buffer.from(await file.arrayBuffer());
  const isPdf = buffer.subarray(0, 4).toString('latin1') === '%PDF';
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b; // .docx is a zip
  const name = file.name.toLowerCase();
  const wantsPdf = name.endsWith('.pdf');
  if (!((wantsPdf && isPdf) || (name.endsWith('.docx') && isZip))) {
    return fail('Choose a Word (.docx) or PDF file.');
  }

  try {
    const blocks = wantsPdf
      ? textToBlocks((await extractText(new Uint8Array(buffer), { mergePages: true })).text)
      : htmlToBlocks((await mammoth.convertToHtml({ buffer })).value);
    return blocks.length ? { ok: true, blocks } : fail('No text found to import.');
  } catch {
    return fail('Could not read this file.');
  }
}
