import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createCourse as createCourseAction, setCoursePublished } from '@/lib/actions/courses';
import { publishBlockers } from '@/lib/publish-check';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, createCourseWithOneLesson, fakeUserId } from '../setup/fixtures';

describe('publishBlockers', () => {
  const lesson = {};
  it.each([
    ['', [], ['Add at least one section', 'Add at least one lesson', 'Add a description']],
    ['   ', [{ lessons: [lesson] }], ['Add a description']],
    ['x', [{ lessons: [] }], ['Add at least one lesson']],
    ['x', [{ lessons: [] }, { lessons: [lesson] }], []],
  ])('description %j, sections %j', (description, sections, expected) => {
    expect(publishBlockers({ description, sections })).toEqual(expected);
  });
});

describe('setCoursePublished', () => {
  it('refuses to publish an empty course, server-side', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const course = await createCourse();
    await prisma.course.update({ where: { id: course.id }, data: { isPublished: false } });

    expect(await setCoursePublished(course.slug, true)).toEqual({
      ok: false,
      error: 'Add at least one section. Add at least one lesson',
    });
    const row = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
    expect(row.isPublished).toBe(false);
  });

  it('publishes a course with a lesson, and always allows unpublishing', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const { course } = await createCourseWithOneLesson();

    expect(await setCoursePublished(course.slug, true)).toEqual({ ok: true });
    expect(await setCoursePublished(course.slug, false)).toEqual({ ok: true });
  });

  it('creates new courses as drafts', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    await createCourse(); // seeds default-pathway
    const { slug } = await createCourseAction({ title: 'Brand new', description: 'd', access: 'open' });

    const row = await prisma.course.findUniqueOrThrow({ where: { slug } });
    expect(row.isPublished).toBe(false);
  });
});
