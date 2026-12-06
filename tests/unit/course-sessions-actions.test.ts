import { beforeEach, describe, expect, it } from 'vitest';
import { createCourseSession } from '@/lib/actions/courseSessions';
import { prisma } from '@/lib/prisma';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

function baseInput(
  courseSlug: string,
  overrides: Partial<Parameters<typeof createCourseSession>[0]> = {},
) {
  const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  return {
    courseSlug,
    cohortId: null,
    type: 'VIRTUAL_CLASS' as const,
    title: 'Live Q&A',
    startsAt,
    durationMinutes: 60,
    timezone: 'America/Denver',
    meetingLink: 'https://example.test/meet',
    repeatWeeks: null,
    ...overrides,
  };
}

describe('createCourseSession', () => {
  beforeEach(() => {
    mockAuthUser('ADMIN', fakeUserId());
  });

  it('rejects a missing meetingLink without throwing', async () => {
    const course = await createCourse();
    const result = await createCourseSession(baseInput(course.slug, { meetingLink: '' }));
    expect(result).toEqual({ ok: false, error: expect.stringContaining('Meeting link') });
  });

  it('rejects a past startsAt', async () => {
    const course = await createCourse();
    const result = await createCourseSession(
      baseInput(course.slug, { startsAt: new Date(Date.now() - 60_000).toISOString() }),
    );
    expect(result.ok).toBe(false);
  });

  it('rejects IN_PERSON_CLASS outright, even though the schema allows it', async () => {
    const course = await createCourse();
    const result = await createCourseSession(baseInput(course.slug, { type: 'IN_PERSON_CLASS' }));
    expect(result).toEqual({ ok: false, error: expect.stringContaining('virtual') });
  });

  it('a repeat request for N weeks creates exactly N rows sharing one recurrenceGroupId', async () => {
    const course = await createCourse();
    const result = await createCourseSession(baseInput(course.slug, { repeatWeeks: 4 }));
    expect(result.ok).toBe(true);

    const rows = await prisma.courseSession.findMany({ where: { courseId: course.id } });
    expect(rows).toHaveLength(4);
    const groupIds = new Set(rows.map((r) => r.recurrenceGroupId));
    expect(groupIds.size).toBe(1);
    expect(rows[0].recurrenceGroupId).not.toBeNull();
  });

  it('refuses a non-Admin caller', async () => {
    mockAuthUser('LEARNER', fakeUserId());
    const course = await createCourse();
    await expect(createCourseSession(baseInput(course.slug))).rejects.toThrow();
  });
});
