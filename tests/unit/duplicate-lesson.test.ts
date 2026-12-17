import { beforeEach, describe, expect, it } from 'vitest';
import { duplicateLesson } from '@/lib/actions/curriculum';
import { getCourseBySlug } from '@/lib/data/courses';
import { prisma } from '@/lib/prisma';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

describe('duplicateLesson', () => {
  beforeEach(() => {
    mockAuthUser('ADMIN', fakeUserId());
  });

  async function setup() {
    const course = await createCourse();
    const section = await prisma.section.create({
      data: { courseId: course.id, title: 'S', order: 99 },
    });
    const make = (title: string, order: number) =>
      prisma.lesson.create({
        data: {
          sectionId: section.id,
          title,
          order,
          type: 'VIDEO',
          durationMinutes: 7,
          handsOnMinutes: 3,
          blocks: {
            create: [
              { type: 'VIDEO', content: 'cap', url: 'https://example.com/v', order: 0 },
              { type: 'BULLET_LIST', content: '', items: ['a', 'b'], order: 1 },
            ],
          },
        },
      });
    return { course, first: await make('First', 0), second: await make('Second', 1) };
  }

  it('inserts a full copy directly after the source', async () => {
    const { course, first } = await setup();

    const { id } = await duplicateLesson(course.slug, first.id);

    const section = (await getCourseBySlug(course.slug))!.sections.find((s) => s.title === 'S')!;
    expect(section.lessons.map((l) => l.title)).toEqual(['First', 'First (copy)', 'Second']);
    const copy = section.lessons[1];
    expect(copy).toMatchObject({ id, type: 'video', durationMinutes: 7, handsOnMinutes: 3 });
    expect(copy.blocks.map((b) => [b.type, b.content, b.items, b.url])).toEqual([
      ['video', 'cap', [], 'https://example.com/v'],
      ['bullet-list', '', ['a', 'b'], undefined],
    ]);
  });

  it('refuses a lesson that belongs to another course', async () => {
    const { first } = await setup();
    await expect(duplicateLesson('some-other-course', first.id)).rejects.toThrow();
  });
});
