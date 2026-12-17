import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/actions/guard', () => ({ requireAdmin: vi.fn(async () => ({})) }));

import { importLessonFile } from '@/lib/actions/lesson-import';

const form = (bytes: Buffer | string, name: string) => {
  const fd = new FormData();
  fd.set('file', new File([new Uint8Array(typeof bytes === 'string' ? Buffer.from(bytes) : bytes)], name));
  return fd;
};

// A valid one-page PDF with no text on it (what a scan-only PDF looks like to a text extractor).
const BLANK_PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n' +
  'trailer<</Root 1 0 R/Size 4>>\n%%EOF';

describe('importLessonFile', () => {
  it('rejects a non-PDF named .pdf', async () => {
    const r = await importLessonFile(form('hello, not a pdf', 'x.pdf'));
    expect(r.ok).toBe(false);
  });
  it('rejects other file types', async () => {
    const r = await importLessonFile(form('hi', 'notes.txt'));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('Word (.docx) or PDF') });
  });
  it('rejects files over 10 MB', async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 1);
    big.write('%PDF');
    const r = await importLessonFile(form(big, 'big.pdf'));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('too large') });
  });
  it('says so when a PDF has no text', async () => {
    const r = await importLessonFile(form(BLANK_PDF, 'scan.pdf'));
    expect(r).toEqual({ ok: false, error: 'No text found to import.' });
  });
});
