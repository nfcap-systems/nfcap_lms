import { beforeEach, describe, expect, it } from 'vitest';
import { createBlankLesson, saveLesson } from '@/lib/actions/curriculum';
import { updateCourseDetails } from '@/lib/actions/courses';
import { deriveLessonType } from '@/lib/derive-lesson-type';
import { getCourseBySlug } from '@/lib/data/courses';
import { prisma } from '@/lib/prisma';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

const text = (content: string) => ({ type: 'text' as const, content, items: [] });
const video = { type: 'video' as const, content: '', items: [], url: 'https://example.com/v' };
const image = { type: 'image' as const, content: '', items: [], url: 'https://example.com/i' };

describe('deriveLessonType', () => {
  it.each([
    ['text', [video, text('a')], 'video'],
    ['text', [image], 'image'],
    ['video', [text('a'), video], 'text'],
    ['video', [], 'text'],
    ['resource', [video], 'resource'],
  ] as const)('%s with %j -> %s', (current, blocks, expected) => {
    expect(deriveLessonType(current, [...blocks])).toBe(expected);
  });
});

describe('lesson autosave actions', () => {
  beforeEach(() => {
    mockAuthUser('ADMIN', fakeUserId());
  });

  async function setup() {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'S', order: 99 },
    });
    const { id } = await createBlankLesson(course.slug, section.id);
    const read = async () =>
      (await getCourseBySlug(course.slug))!.sections
        .find((s) => s.id === section.id)!
        .lessons.find((l) => l.id === id)!;
    return { course, id, read };
  }

  it('a new lesson has one empty text block', async () => {
    const { read } = await setup();
    const lesson = await read();
    expect(lesson.type).toBe('text');
    expect(lesson.blocks.map((b) => [b.type, b.content])).toEqual([['text', '']]);
  });

  it('replaces fields and blocks in order, and derives the type', async () => {
    const { course, id, read } = await setup();
    const result = await saveLesson(course.slug, id, {
      title: ' Trowels ',
      durationMinutes: 12,
      handsOnMinutes: 30,
      blocks: [video, text('after')],
    });
    expect(result).toEqual({ ok: true });
    const lesson = await read();
    expect(lesson).toMatchObject({
      title: 'Trowels',
      type: 'video',
      durationMinutes: 12,
      handsOnMinutes: 30,
    });
    expect(lesson.blocks.map((b) => b.type)).toEqual(['video', 'text']);
  });

  it('stores a blank title as "Untitled lesson" so learners never see an empty row', async () => {
    const { course, id, read } = await setup();
    await saveLesson(course.slug, id, {
      title: '  ',
      durationMinutes: 5,
      handsOnMinutes: 0,
      blocks: [text('')],
    });
    expect((await read()).title).toBe('Untitled lesson');
  });

  it('rejects bad minutes without touching the lesson', async () => {
    const { course, id, read } = await setup();
    const result = await saveLesson(course.slug, id, {
      title: 'x',
      durationMinutes: -1,
      handsOnMinutes: 0,
      blocks: [],
    });
    expect(result.ok).toBe(false);
    expect((await read()).blocks).toHaveLength(1);
  });

  it('refuses a lesson from another course', async () => {
    const { id, read } = await setup();
    const result = await saveLesson('some-other-course', id, {
      title: 'x',
      durationMinutes: 5,
      handsOnMinutes: 0,
      blocks: [],
    });
    expect(result.ok).toBe(false);
    expect((await read()).blocks).toHaveLength(1);
  });

  it('two overlapping saves leave one set of blocks, not both', async () => {
    const { course, id, read } = await setup();
    const save = (label: string) =>
      saveLesson(course.slug, id, {
        title: label,
        durationMinutes: 5,
        handsOnMinutes: 0,
        blocks: Array.from({ length: 40 }, (_, i) => text(`${label} ${i}`)),
      });
    for (let round = 0; round < 15; round++) {
      await Promise.all([save('a'), save('b'), save('c')]);
      expect((await read()).blocks).toHaveLength(40);
    }
  }, 60_000);

  it('is admin-only', async () => {
    const { course, id } = await setup();
    mockAuthUser('LEARNER', fakeUserId());
    await expect(
      saveLesson(course.slug, id, { title: 'x', durationMinutes: 5, handsOnMinutes: 0, blocks: [] }),
    ).rejects.toThrow();
  });

  it('saves course title and description', async () => {
    const { course } = await setup();
    expect(await updateCourseDetails(course.slug, { title: ' New ', description: 'Why' })).toEqual({
      ok: true,
    });
    expect(await getCourseBySlug(course.slug)).toMatchObject({ title: 'New', description: 'Why' });
  });

  it('refuses an empty course title, and an empty description on a published course', async () => {
    const { course } = await setup();
    expect((await updateCourseDetails(course.slug, { title: ' ', description: 'x' })).ok).toBe(false);
    await prisma.course.update({ where: { id: course.id }, data: { isPublished: true } });
    expect((await updateCourseDetails(course.slug, { title: 'T', description: ' ' })).ok).toBe(false);
    await prisma.course.update({ where: { id: course.id }, data: { isPublished: false } });
    expect((await updateCourseDetails(course.slug, { title: 'T', description: '' })).ok).toBe(true);
  });
});
