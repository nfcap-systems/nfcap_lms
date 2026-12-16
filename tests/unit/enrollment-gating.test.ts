import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { enroll, markLessonComplete, grantCourseUnlock } from '@/lib/actions/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, createCourseWithOneLesson, fakeUserId } from '../setup/fixtures';

describe('enrollment gating', () => {
  let learnerId: string;

  beforeEach(() => {
    learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
  });

  it('enrolls freely in an OPEN course', async () => {
    const course = await createCourse({ access: 'OPEN' });

    await enroll(course.slug);

    const enrollment = await prisma.enrollment.findUnique({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
    });
    expect(enrollment).not.toBeNull();
  });

  it('refuses to enroll in a RESTRICTED course with no unlock', async () => {
    const course = await createCourse({ access: 'RESTRICTED' });

    const result = await enroll(course.slug);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/restricted/i);

    const enrollment = await prisma.enrollment.findUnique({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
    });
    expect(enrollment).toBeNull();
  });

  it('allows enrollment in a RESTRICTED course once an admin grants a CourseUnlock', async () => {
    const course = await createCourse({ access: 'RESTRICTED' });
    mockAuthUser('ADMIN', fakeUserId());
    await grantCourseUnlock(learnerId, course.slug);

    mockAuthUser('LEARNER', learnerId);
    await enroll(course.slug);

    const enrollment = await prisma.enrollment.findUnique({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
    });
    expect(enrollment).not.toBeNull();
  });

  it('still refuses to mark a lesson complete in a RESTRICTED, unenrolled course', async () => {
    const course = await createCourse({ access: 'RESTRICTED' });

    const result = await markLessonComplete(course.slug, 'lesson-1');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/restricted/i);
  });

  it('refuses to enroll in an unpublished course', async () => {
    const course = await createCourse({ access: 'OPEN' });
    await prisma.course.update({ where: { id: course.id }, data: { isPublished: false } });

    expect(await enroll(course.slug)).toEqual({
      ok: false,
      error: 'This course is not available right now.',
    });
    expect(await prisma.enrollment.count({ where: { courseId: course.id } })).toBe(0);
  });

  it('an enrolled learner cannot complete a lesson while the course is unpublished', async () => {
    const { course, lesson } = await createCourseWithOneLesson();
    expect(await enroll(course.slug)).toEqual({ ok: true });

    await prisma.course.update({ where: { id: course.id }, data: { isPublished: false } });
    expect(await markLessonComplete(course.slug, lesson.id)).toEqual({
      ok: false,
      error: 'This course is not available right now.',
    });

    await prisma.course.update({ where: { id: course.id }, data: { isPublished: true } });
    expect(await markLessonComplete(course.slug, lesson.id)).toEqual({ ok: true });
  });

  it('non-admins cannot grant a course unlock', async () => {
    const course = await createCourse({ access: 'RESTRICTED' });
    mockAuthUser('LEARNER', fakeUserId());

    await expect(grantCourseUnlock(learnerId, course.slug)).rejects.toThrow(/admin/i);
  });
});
