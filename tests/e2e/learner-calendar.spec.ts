import { test, expect } from './setup/base';
import { prisma } from '@/lib/prisma';
import {
  createCourse,
  enrollLearner,
  createWioaMasterCase,
  createAppointment,
  fakeUserId,
} from '../setup/fixtures';
import { E2eTestUser } from './setup/supabase-test-user';
import { loginAs } from './setup/login';

test.describe('learner calendar', () => {
  test('shows items from multiple sources on both the list and grid views, each linking through', async ({
    page,
  }) => {
    const course = await createCourse();
    const learner = await E2eTestUser.create('LEARNER');

    try {
      await enrollLearner(learner.id, course.id);
      const masterCase = await createWioaMasterCase({ learnerId: learner.id });

      const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
      await prisma.courseSession.create({
        data: {
          courseId: course.id,
          type: 'VIRTUAL_CLASS',
          title: 'Live Q&A',
          startsAt: soon,
          endsAt: new Date(soon.getTime() + 3600_000),
          timezone: 'America/Denver',
          // example.com (not example.test — the .test TLD is reserved to never resolve, so a
          // real browser popup navigation to it lands on a DNS error page in CI).
          meetingLink: 'https://example.com/meet',
          createdBy: fakeUserId(),
        },
      });
      await createAppointment({ masterCaseId: masterCase.id, scheduledAt: soon });

      await loginAs(page, learner);
      await page.goto('/learner/calendar');

      // list view: scope to row titles; each day cell also holds a hidden hover card with the same text
      await expect(page.locator('.calrow-title', { hasText: 'Live Q&A' })).toBeVisible();
      await expect(page.locator('.calrow-title', { hasText: 'Intake appointment' })).toBeVisible();

      await page.getByRole('button', { name: 'Full calendar' }).click();
      await expect(page.getByText('Live Q&A')).toBeVisible();

      await page.getByRole('button', { name: 'Upcoming list' }).click();

      const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('button', { name: 'Join link' }).click(),
      ]);
      expect(popup.url()).toContain('example.com');
      await popup.close();

      await page.getByRole('button', { name: 'View' }).click();
      await expect(page).toHaveURL(/\/learner\/funding/);
    } finally {
      await learner.delete();
    }
  });
});
