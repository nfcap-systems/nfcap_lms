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
import type { Page } from '@playwright/test';

/** `/coordinator/[caseId]` has a known, pre-existing `cacheComponents` (PPR) "resumable slots"
 * tree mismatch (`docs/build/DEFECTS_AND_HARDENING.md` D-1) — its component tree shape genuinely
 * varies with case data, so React occasionally discards the resumed server tree and falls back to
 * a full client-side re-render shortly after first paint. Caught live here: clicking the "New
 * status" trigger could open the Radix Select, only for that re-render to remount the whole page
 * a moment later and silently reset the Select's local `open` state back to closed before the
 * next action ran. D-1 fixed the symptom where this swallowed a thrown Server Action's message;
 * it didn't (and can't, short of a real cacheComponents fix) stop the remount itself from
 * happening. Retrying the click — each attempt re-queries the DOM by role/label, so it survives a
 * remount — rides out the race instead of failing on it. */
async function openStatusSelect(page: Page): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await page.getByLabel('New status').click();
    try {
      await page.getByRole('option').first().waitFor({ state: 'visible', timeout: 3000 });
      return;
    } catch {
      if (attempt === 3) throw new Error('Could not open the "New status" dropdown.');
    }
  }
}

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
      // The status-change control (CurrentStatusCard, WioaCaseDetailView.tsx) now sits always
      // expanded under the current phase's step row (the "You are here" card, matching
      // temp_ss/mockups/WIOA-PIPELINE-I-unified-step-component.html) rather than collapsed behind
      // an "Advance" button or living under a "Status history" tab. The dropdown itself is the
      // Radix-based admin-ui Select (a <button role="combobox">, not a native <select>), so it's
      // opened and its option clicked rather than driven with Playwright's selectOption().
      await openStatusSelect(page);
      await page
        .getByRole('option', { name: WIOA_ELIGIBILITY_STATUS_LABEL.WORKFORCE_BOARD_MATCHED })
        .click();
      await page.getByRole('button', { name: 'Save status' }).click();

      await expect
        .poll(
          async () =>
            (await prisma.wioaCase.findUniqueOrThrow({ where: { id: masterCase.id } })).status,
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

      // ce5745b added a client-side preemptive block (getEligibilityBlockReason, StatusCard):
      // the WIOA Eligible option itself is rendered `disabled` with the block reason appended to
      // its label, so a real user can never select it in the first place — there's no save
      // round-trip to the server to fail anymore. Assert the option is disabled and carries the
      // reason instead of trying to select it. The dropdown is the Radix-based admin-ui Select
      // (a <button role="combobox">, options rendered as role="option" in a portal, not a native
      // <select>/<option>), so it has to be opened first.
      await openStatusSelect(page);
      const eligibleOption = page.getByRole('option', {
        name: WIOA_ELIGIBILITY_STATUS_LABEL.WIOA_ELIGIBLE,
      });
      await expect(eligibleOption).toHaveCount(1);
      await expect(eligibleOption).toBeDisabled();
      await expect(eligibleOption).toHaveText(/still needs to be accepted/i);

      await expect
        .poll(
          async () =>
            (await prisma.wioaCase.findUniqueOrThrow({ where: { id: masterCase.id } })).status,
        )
        .toBe('ELIGIBILITY_UNDER_REVIEW');
    } finally {
      await coordinator.delete();
    }
  });
});
