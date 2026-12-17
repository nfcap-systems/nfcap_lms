import { beforeEach, describe, expect, it } from 'vitest';
import { setCourseThumbnail } from '@/lib/actions/courseThumbnail';
import { getCourseBySlug } from '@/lib/data/courses';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

describe('setCourseThumbnail', () => {
  beforeEach(() => {
    mockAuthUser('ADMIN', fakeUserId());
  });

  it('stores a gallery key and clears it with null', async () => {
    const { slug } = await createCourse();
    expect(await setCourseThumbnail(slug, 'g:pine')).toEqual({ ok: true });
    expect((await getCourseBySlug(slug))!.thumbnail).toBe('g:pine');
    expect(await setCourseThumbnail(slug, null)).toEqual({ ok: true });
    expect((await getCourseBySlug(slug))!.thumbnail).toBeNull();
  });

  it.each(['g:nope', 'g:toString', 'u:../secrets', 'u:a b.webp', 'https://evil.test/x.png', "u:x');color:red"])(
    'refuses %s',
    async (value) => {
      const { slug } = await createCourse();
      expect((await setCourseThumbnail(slug, value)).ok).toBe(false);
      expect((await getCourseBySlug(slug))!.thumbnail).toBeNull();
    },
  );

  it('is admin only', async () => {
    const { slug } = await createCourse();
    mockAuthUser('LEARNER', fakeUserId());
    await expect(setCourseThumbnail(slug, 'g:pine')).rejects.toThrow();
  });
});
