import { test, expect } from './setup/base';
import { prisma } from '@/lib/prisma';
import { createCourse, enrollLearner, fakeUserId } from '../setup/fixtures';
import { E2eTestUser } from './setup/supabase-test-user';
import { loginAs } from './setup/login';

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test.describe('learner calendar — personal events', () => {
  test('add, edit and delete a personal event through the real form; a non-personal item has no edit/delete controls', async ({
    page,
  }) => {
    const course = await createCourse();
    const learner = await E2eTestUser.create('LEARNER');

    try {
      await enrollLearner(learner.id, course.id);
      const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
      await prisma.courseSession.create({
        data: {
          courseId: course.id,
          type: 'VIRTUAL_CLASS',
          title: 'Live Q&A',
          startsAt: soon,
          endsAt: new Date(soon.getTime() + 3600_000),
          timezone: 'America/Denver',
          meetingLink: 'https://example.test/meet',
          createdBy: fakeUserId(),
        },
      });

      await loginAs(page, learner);
      await page.goto('/learner/calendar');

      // The non-personal class row has no edit/delete icon buttons.
      const classRow = page.locator('.calrow', { hasText: 'Live Q&A' });
      await expect(classRow.getByLabel('Edit')).toHaveCount(0);
      await expect(classRow.getByLabel('Delete')).toHaveCount(0);

      await page.getByRole('button', { name: 'Add event' }).click();
      await page.getByLabel('Title').fill('Submit timesheet');
      await page.getByLabel('Start').fill(toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000)));
      await page.getByRole('button', { name: 'Save event' }).click();

      const personalRow = page.locator('.calrow', { hasText: 'Submit timesheet' });
      await expect(personalRow).toBeVisible();
      await expect(personalRow.getByLabel('Edit')).toBeVisible();
      await expect(personalRow.getByLabel('Delete')).toBeVisible();

      await personalRow.getByLabel('Edit').click();
      await page.getByLabel('Title').fill('Submit timesheet (updated)');
      await page.getByRole('button', { name: 'Save event' }).click();
      await expect(
        page.locator('.calrow', { hasText: 'Submit timesheet (updated)' }),
      ).toBeVisible();

      await expect
        .poll(() => prisma.personalCalendarEvent.findMany({ where: { learnerId: learner.id } }))
        .toHaveLength(1);

      await page
        .locator('.calrow', { hasText: 'Submit timesheet (updated)' })
        .getByLabel('Delete')
        .click();
      // Scoped to the confirm dialog — the row's own "Delete" icon button (aria-label="Delete")
      // is still in the accessibility tree behind the native <dialog>, so an unscoped
      // getByRole('button', { name: 'Delete' }) matches both and Playwright's strict mode errors.
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();

      await expect
        .poll(() => prisma.personalCalendarEvent.findMany({ where: { learnerId: learner.id } }))
        .toHaveLength(0);
    } finally {
      await learner.delete();
    }
  });
});
