import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  role: 'ADMIN' as string,
  prisma: {
    lesson: { findFirst: vi.fn() },
    lessonFile: {
      aggregate: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    course: { updateMany: vi.fn() },
    courseUnlock: { findUnique: vi.fn() },
  },
  upload: vi.fn(async () => 'application/pdf'),
  remove: vi.fn(async () => {}),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
vi.mock('@/lib/supabase/server', () => ({ getRole: () => m.role }));
vi.mock('@/lib/actions/guard', () => ({
  requireAdmin: vi.fn(async () => {
    if (m.role !== 'ADMIN') throw new Error('Admin access required.');
    return { id: 'admin1' };
  }),
  requireUser: vi.fn(async () => ({ id: 'u1' })),
}));
vi.mock('@/lib/supabase/lesson-storage', () => ({
  uploadLessonFile: m.upload,
  deleteLessonFile: m.remove,
  getLessonFileSignedUrl: vi.fn(async () => 'https://signed.example/f'),
  InvalidLessonFileError: class extends Error {},
}));

import { addLessonFile, getLessonFileUrl, removeLessonFile } from '@/lib/actions/lesson-files';

const fd = () => {
  const f = new FormData();
  f.set('file', new File(['%PDF-1'], 'syllabus.pdf', { type: 'application/pdf' }));
  return f;
};
const fileRow = (course: { isPublished: boolean; access: 'OPEN' | 'RESTRICTED' }) => ({
  path: 'l1/a.pdf',
  lesson: { section: { course: { id: 'c1', ...course } } },
});

beforeEach(() => {
  vi.clearAllMocks();
  m.role = 'ADMIN';
});

describe('lesson files', () => {
  it('admin add stores the file and a row with the next order', async () => {
    m.prisma.lesson.findFirst.mockResolvedValue({ id: 'l1' });
    m.prisma.lessonFile.aggregate.mockResolvedValue({ _max: { order: 2 } });
    m.prisma.lessonFile.create.mockImplementation(async ({ data }) => ({ id: 'f1', ...data }));
    const r = await addLessonFile('slug', 'l1', fd());
    expect(r).toMatchObject({ ok: true, file: { id: 'f1', name: 'syllabus.pdf' } });
    expect(m.upload).toHaveBeenCalledOnce();
    expect(m.prisma.lessonFile.create.mock.calls[0][0].data.order).toBe(3);
  });

  it('non-admin add throws', async () => {
    m.role = 'LEARNER';
    await expect(addLessonFile('slug', 'l1', fd())).rejects.toThrow();
    expect(m.upload).not.toHaveBeenCalled();
  });

  it('remove deletes the row and the stored file', async () => {
    m.prisma.lessonFile.findFirst.mockResolvedValue({ id: 'f1', path: 'l1/a.pdf' });
    expect(await removeLessonFile('slug', 'f1')).toEqual({ ok: true });
    expect(m.prisma.lessonFile.delete).toHaveBeenCalled();
    expect(m.remove).toHaveBeenCalledWith('l1/a.pdf');
  });

  it('learner is refused a restricted course they are not unlocked for', async () => {
    m.role = 'LEARNER';
    m.prisma.lessonFile.findUnique.mockResolvedValue(
      fileRow({ isPublished: true, access: 'RESTRICTED' }),
    );
    m.prisma.courseUnlock.findUnique.mockResolvedValue(null);
    await expect(getLessonFileUrl('f1')).rejects.toThrow();
  });

  it('learner with an unlock, an open course, and admins get a URL; unpublished is refused', async () => {
    m.role = 'LEARNER';
    m.prisma.lessonFile.findUnique.mockResolvedValue(
      fileRow({ isPublished: true, access: 'RESTRICTED' }),
    );
    m.prisma.courseUnlock.findUnique.mockResolvedValue({ id: 'x' });
    expect(await getLessonFileUrl('f1')).toBe('https://signed.example/f');

    m.prisma.lessonFile.findUnique.mockResolvedValue(
      fileRow({ isPublished: true, access: 'OPEN' }),
    );
    expect(await getLessonFileUrl('f1')).toBe('https://signed.example/f');

    m.prisma.lessonFile.findUnique.mockResolvedValue(
      fileRow({ isPublished: false, access: 'OPEN' }),
    );
    await expect(getLessonFileUrl('f1')).rejects.toThrow();
    m.role = 'ADMIN';
    expect(await getLessonFileUrl('f1')).toBe('https://signed.example/f');
  });
});
