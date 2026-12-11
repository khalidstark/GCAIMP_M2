import { expect, test } from '@playwright/test';
import {
  ACCOUNTS,
  expandRow,
  expectDone,
  expectError,
  openCurriculum,
  openView,
  rowWith,
  signIn,
} from './helpers';

// One proposal travels the whole path: revised by the instructor, approved by the reviewer,
// escalated by the dean, approved by the university, and the draft curriculum is then activated.
// Each step depends on the database state the previous step left, so the steps run in order.
test.describe.configure({ mode: 'serial' });

const NEW_TITLE = `E2E proposal ${Date.now()}`;
const ESCALATED_TITLE = 'Make Computer Networks mandatory';

test('1. instructor revises a returned proposal and it is resubmitted', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openCurriculum(page);
  await openView(page, 'My proposals');

  const row = rowWith(page, 'Proposal #2 ');
  await expect(row.locator('.faculty-main .status-chip')).toHaveText('Returned for revision');
  await expandRow(row);

  await expect(row.getByRole('blockquote')).toContainText('ILO3 must be measurable');
  await row.getByLabel(/^Proposed state summary/).fill('ILO1 split into two, each measurable');
  await row.getByRole('button', { name: 'Revise and resubmit' }).click();

  await expectDone(page);
  await expect(row.locator('.faculty-main .status-chip')).toHaveText('Resubmitted');
});

test('2. instructor submits a new proposal through the form', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openCurriculum(page);
  await openView(page, 'My proposals');

  await page.getByRole('button', { name: 'New proposal' }).click();
  await page.getByLabel(/^Course/).selectOption('CSEN601');
  await page.getByLabel(/^Program/).selectOption({ label: 'Computer Science' });
  await page.getByLabel(/^Curriculum version/).selectOption({ label: 'v3 · 2026-2027 (Draft)' });
  await page.getByLabel(/^Modification type/).selectOption('Add Course');
  await page.getByLabel(/^Title/).fill(NEW_TITLE);
  await page.getByLabel(/^Rationale/).fill('Industry needs machine learning skills in the core.');
  await page.getByRole('button', { name: 'Submit proposal' }).click();

  await expectDone(page);
  await expect(rowWith(page, NEW_TITLE).locator('.faculty-main .status-chip')).toHaveText('Awaiting review');
});

test('3. reviewer sees the new proposal and approves a pending one', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.reviewer);
  await openCurriculum(page);
  await openView(page, 'Review queue');
  await expect(rowWith(page, NEW_TITLE)).toBeVisible();

  const row = rowWith(page, 'Move Data Structures earlier');
  await expandRow(row);
  await row.locator('[data-decision="Approved"]').click();
  await row.getByRole('button', { name: 'Record decision' }).click();

  await expectDone(page);
  await expect(row.locator('.faculty-main .status-chip')).toHaveText('Reviewed, awaiting Dean');
});

test('4. dean escalates a reviewer-approved proposal, and initiatives stay read-only', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.dean);
  await openCurriculum(page);
  await openView(page, 'Approvals');
  await expect(page.getByText('Read-only · decided in Innovation').first()).toBeVisible();

  const row = rowWith(page, ESCALATED_TITLE);
  await expandRow(row);
  await row.locator('[data-decision="Escalated"]').click();
  await row.getByRole('button', { name: 'Record decision' }).click();

  await expectDone(page);
});

test('5. a stale second decision is refused with the reason and the fix', async ({ context }) => {
  await signIn(context, ACCOUNTS.management);

  // The stale page loads the escalation and is left open.
  const stale = await context.newPage();
  await openCurriculum(stale);
  await openView(stale, 'Escalations');
  const staleRow = rowWith(stale, ESCALATED_TITLE);
  await expect(staleRow).toBeVisible();

  // The second page decides first.
  const current = await context.newPage();
  await openCurriculum(current);
  await openView(current, 'Escalations');
  const currentRow = rowWith(current, ESCALATED_TITLE);
  await expandRow(currentRow);
  await currentRow.locator('[data-decision="Approved"]').click();
  await currentRow.getByRole('button', { name: 'Record decision' }).click();
  await expectDone(current);

  // The server has already recorded the decision, so the stale page's attempt must fail with a reason.
  await expandRow(staleRow);
  await staleRow.locator('[data-decision="Rejected"]').click();
  await staleRow.getByRole('button', { name: 'Record decision' }).click();
  await expectError(stale, 'has not been escalated');
});

test('6. instructor sees the university decision on their proposal', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openCurriculum(page);
  await openView(page, 'My proposals');

  await expect(rowWith(page, ESCALATED_TITLE).locator('.faculty-main .status-chip')).toHaveText('Approved by University');
});

test('7. dean compares the draft with the active version and approves it', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.dean);
  await openCurriculum(page);
  await openView(page, 'Versions');

  const draft = rowWith(page, 'v3 · 2026-2027');
  await expandRow(draft);
  await expect(draft.locator('.diff-row')).toContainText('CSEN602');
  await expect(draft.locator('.diff-chip[data-kind="Added"]')).toBeVisible();

  await draft.getByRole('button', { name: 'Approve as active version' }).click();
  await page
    .getByRole('alertdialog', { name: 'Confirm approval' })
    .getByRole('button', { name: 'Yes, approve' })
    .click();

  await expectDone(page);
  await expect(rowWith(page, 'v3 · 2026-2027').locator('.faculty-main .status-chip').first()).toHaveText('Active');
  await expect(rowWith(page, 'v2 · 2025-2026').locator('.faculty-main .status-chip').first()).toHaveText('Archived');
});
