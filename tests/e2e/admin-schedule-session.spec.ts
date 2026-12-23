import { test, expect } from './setup/base';
import { prisma } from '@/lib/prisma';
import { createCourse, enrollLearner } from '../setup/fixtures';
import { E2eTestUser } from './setup/supabase-test-user';
import { loginAs } from './setup/login';

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test.describe('admin — schedule a course session', () => {
  test('a one-off virtual class shows up on the learner calendar', async ({ page }) => {
    const course = await createCourse();
    const admin = await E2eTestUser.create('ADMIN');
    const learner = await E2eTestUser.create('LEARNER');

    try {
      await enrollLearner(learner.id, course.id);
      await loginAs(page, admin);
      await page.goto(`/admin/courses/${course.slug}/edit`);
      await page.getByRole('button', { name: 'Sessions' }).click();
      await page.getByRole('button', { name: 'Schedule session' }).click();

      await page.getByLabel('Title').fill('Live Q&A');
      await page
        .getByLabel('Date & time')
        .fill(toLocalInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
      await page.getByLabel('Meeting link').fill('https://example.test/meet');
      await page.getByRole('button', { name: 'Schedule' }).click();

      await expect(page.getByText('Live Q&A')).toBeVisible();

      await page.context().clearCookies();
      await loginAs(page, learner);
      await page.goto('/learner/calendar');
      await expect(page.locator('.calrow-title', { hasText: 'Live Q&A' })).toBeVisible();
    } finally {
      await learner.delete();
      await admin.delete();
    }
  });

  test('a 3-week repeat creates 3 occurrences', async ({ page }) => {
    const course = await createCourse();
    const admin = await E2eTestUser.create('ADMIN');

    try {
      await loginAs(page, admin);
      await page.goto(`/admin/courses/${course.slug}/edit`);
      await page.getByRole('button', { name: 'Sessions' }).click();
      await page.getByRole('button', { name: 'Schedule session' }).click();

      await page.getByLabel('Title').fill('Weekly class');
      await page
        .getByLabel('Date & time')
        .fill(toLocalInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
      await page.getByLabel('Meeting link').fill('https://example.test/meet');
      await page.getByLabel('Repeat weekly').check();
      await page.getByLabel('For how many weeks').fill('3');
      await page.getByRole('button', { name: 'Schedule' }).click();

      await expect
        .poll(() => prisma.courseSession.findMany({ where: { courseId: course.id } }))
        .toHaveLength(3);
    } finally {
      await admin.delete();
    }
  });
});
