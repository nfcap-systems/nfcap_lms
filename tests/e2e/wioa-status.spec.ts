import { test, expect } from './setup/base';
import { prisma } from '@/lib/prisma';
import {
  createCourse,
  createDocumentRequirement,
  createWioaMasterCase,
  createWorkforceBoard,
  fakeUserId,
} from '../setup/fixtures';
import { WIOA_ELIGIBILITY_STATUS_LABEL } from '@/lib/wioa/status';
import { E2eTestUser } from './setup/supabase-test-user';
import { loginAs } from './setup/login';

test.describe('WIOA eligibility status changes', () => {
  test('a coordinator can advance a case to the next status', async ({ page }) => {
    await createCourse({ access: 'RESTRICTED' });
    const coordinator = await E2eTestUser.create('WIOA_COORDINATOR');
    const masterCase = await createWioaMasterCase({
      learnerId: fakeUserId(),
      status: 'REGISTERED',
    });

    try {
      await loginAs(page, coordinator);
      await page.goto(`/coordinator/${masterCase.id}`);
      // The status-change control (StatusCard, WioaCaseDetailView.tsx) now sits directly under
      // the eligibility step path on the default view, collapsed behind an "Advance" button
      // (DEMO-1/Ticket B) rather than living under a "Status history" tab.
      await page.getByRole('button', { name: 'Advance' }).click();

      await page
        .getByLabel('New status')
        .selectOption({ label: WIOA_ELIGIBILITY_STATUS_LABEL.WORKFORCE_BOARD_MATCHED });
      await page.getByRole('button', { name: 'Save status' }).click();

      await expect
        .poll(
          async () => (await prisma.wioaCase.findUniqueOrThrow({ where: { id: masterCase.id } })).status,
        )
        .toBe('WORKFORCE_BOARD_MATCHED');

      const history = await prisma.wioaStatusHistory.findMany({
        where: { masterCaseId: masterCase.id },
      });
      expect(history).toHaveLength(1);
      expect(history[0].changedBy).toBe(coordinator.id);
    } finally {
      await coordinator.delete();
    }
  });

  test('a case with unresolved documents cannot be moved to WIOA Eligible', async ({ page }) => {
    const board = await createWorkforceBoard();
    const coordinator = await E2eTestUser.create('WIOA_COORDINATOR');
    const masterCase = await createWioaMasterCase({
      learnerId: fakeUserId(),
      workforceBoardId: board.id,
      status: 'ELIGIBILITY_UNDER_REVIEW',
    });
    const requirement = await createDocumentRequirement(board.id, 'Proof of ID');
    await prisma.wioaDocument.create({
      data: { masterCaseId: masterCase.id, requirementId: requirement.id, status: 'MISSING' },
    });

    try {
      await loginAs(page, coordinator);
      await page.goto(`/coordinator/${masterCase.id}`);
      await page.getByRole('button', { name: 'Advance' }).click();

      // ce5745b added a client-side preemptive block (getEligibilityBlockReason, StatusCard):
      // the WIOA Eligible <option> itself is rendered `disabled` with the block reason appended
      // to its label, so a real user (and Playwright's selectOption, which waits for the target
      // option to become actionable/non-disabled and would hang here until the test timeout)
      // can never select it in the first place — there's no save round-trip to the server to
      // fail anymore. Assert the option is disabled and carries the reason instead of trying to
      // select it.
      const eligibleOption = page
        .getByLabel('New status')
        .locator('option', { hasText: WIOA_ELIGIBILITY_STATUS_LABEL.WIOA_ELIGIBLE });
      await expect(eligibleOption).toHaveCount(1);
      await expect(eligibleOption).toBeDisabled();
      await expect(eligibleOption).toHaveText(/still needs to be accepted/i);

      await expect
        .poll(
          async () => (await prisma.wioaCase.findUniqueOrThrow({ where: { id: masterCase.id } })).status,
        )
        .toBe('ELIGIBILITY_UNDER_REVIEW');
    } finally {
      await coordinator.delete();
    }
  });
});
