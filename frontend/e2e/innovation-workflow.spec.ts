import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACCOUNTS, expandRow, expectError, rowWith, signIn } from './helpers';

// Component 4 end to end. One new initiative travels the whole path: registered by an instructor,
// given a milestone and evidence, sent to the dean and approved. Then a dean schedules a one-seat
// training session that an instructor registers for, a TA finds full, and the instructor cancels.
// Each step depends on the database state the previous step left, so the steps run in order.
test.describe.configure({ mode: 'serial' });

const STAMP = Date.now();
const INITIATIVE = `E2E initiative ${STAMP}`;
const MILESTONE = 'Collect baseline survey';
const EVIDENCE = 'Survey results sheet';
const SESSION = `E2E Copilot session ${STAMP}`;
const TOOL = 'GitHub Copilot';

/** Opens Innovation through the sidebar, the way a member would. */
async function openInnovation(page: Page) {
  await page.goto('/');
  await page.locator('.side-nav').getByRole('button', { name: /^Innovation/ }).click();
  await expect(page.getByRole('tablist', { name: 'Innovation views' })).toBeVisible();
}

async function openTab(page: Page, name: string) {
  await page.getByRole('tab', { name }).click();
  await expect(page.getByRole('tab', { name, selected: true })).toBeVisible();
}

/** A success notice inside one part of the page (each initiative has its own). */
async function expectDoneIn(scope: Locator) {
  await expect(scope.getByRole('status').filter({ hasText: 'Done.' })).toBeVisible();
}

function panel(page: Page, heading: string): Locator {
  return page.locator('section.panel').filter({ has: page.getByRole('heading', { name: heading }) });
}

const statusOf = (row: Locator) => row.locator('.faculty-main .status-chip');

test('1. instructor registers a new initiative for a course they teach', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openInnovation(page);
  await openTab(page, 'My initiatives');

  await page.getByRole('button', { name: 'Register initiative' }).click();
  // The current semester is chosen already, so the instructor's offerings load straight away.
  await page.getByLabel('Course offering').selectOption('CSEN501|T1');
  await page.getByLabel('Target start semester').selectOption({ label: 'Spring 2026-2027' });
  // The field's name ends with its character counter ("Title 0/150").
  await page.getByRole('textbox', { name: /^Title/ }).fill(INITIATIVE);
  await page.getByLabel(/^Motivation/).fill('Students ask for more practice between lectures.');
  await page.getByRole('button', { name: 'Register initiative' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Done.' })).toBeVisible();
  await expect(statusOf(rowWith(page, INITIATIVE))).toHaveText('Draft');
});

test('2. instructor adds and completes a milestone, adds evidence, and asks the dean', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openInnovation(page);
  const row = rowWith(page, INITIATIVE);
  await expandRow(row);

  await row.getByLabel('Milestone title').fill(MILESTONE);
  await row.getByLabel('Due date').fill('2030-01-31');
  await row.getByRole('button', { name: 'Add milestone' }).click();
  await expectDoneIn(row);
  const milestone = row.getByRole('row', { name: new RegExp(MILESTONE) });
  await expect(milestone).toBeVisible();

  await milestone.getByRole('button', { name: 'Mark complete' }).click();
  await expect(milestone).toContainText('Completed');
  await expect(row.getByLabel('Milestones completed')).toBeVisible();

  await row.getByLabel('Paste a link').check();
  await row.getByLabel('Link', { exact: true }).fill('https://example.org/survey-results');
  await row.getByLabel('Evidence title').fill(EVIDENCE);
  await row.getByRole('button', { name: 'Add evidence' }).click();
  await expect(row.getByRole('list', { name: 'Evidence' }).getByRole('link', { name: EVIDENCE })).toHaveAttribute(
    'href',
    'https://example.org/survey-results',
  );

  await row.getByRole('button', { name: 'Request dean approval' }).click();
  await expect(statusOf(row)).toHaveText('Pending Approval');
  await expect(row.getByRole('button', { name: 'Request dean approval' })).toHaveCount(0);
});

test('3. dean sees the initiative waiting and approves it', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.dean);
  await openInnovation(page);
  // A dean's first Innovation tab is the approvals list.
  await expect(page.getByRole('tab', { name: 'Initiative approvals', selected: true })).toBeVisible();

  const row = rowWith(page, INITIATIVE);
  await expandRow(row);
  // The dean reads the instructor's work but cannot change it.
  await expect(row.getByRole('link', { name: EVIDENCE })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Add milestone' })).toHaveCount(0);

  await row.locator('[data-decision="Approved"]').click();
  await row.getByLabel(/^Comments/).fill('Good plan, share the survey results with the department.');
  await row.getByRole('button', { name: 'Record decision' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Done.' })).toContainText('notified');
  await expect(rowWith(page, INITIATIVE)).toHaveCount(0);
});

test("4. instructor sees the dean's decision and comment", async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openInnovation(page);

  const row = rowWith(page, INITIATIVE);
  await expect(statusOf(row)).toHaveText('Approved');
  await expandRow(row);
  await expect(row).toContainText('share the survey results with the department');
});

test('5. a refused action tells the member why and how to fix it', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.dean);
  await openInnovation(page);
  await openTab(page, 'Schedule training');

  await page.getByLabel('Tool').selectOption({ label: TOOL });
  await page.getByLabel('Date', { exact: true }).fill('2030-03-01');
  await page.getByLabel('Title', { exact: true }).fill(SESSION);
  await page.getByLabel('Capacity').fill('1');
  await page.getByRole('button', { name: 'Schedule session' }).click();

  await expectError(page, 'An online session needs a platform.');
});

test('6. dean schedules a one-seat online session and opens it in Training', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.dean);
  await openInnovation(page);
  await openTab(page, 'Schedule training');

  await page.getByLabel('Tool').selectOption({ label: TOOL });
  await page.getByLabel('Date', { exact: true }).fill('2030-03-01');
  await page.getByLabel('Title', { exact: true }).fill(SESSION);
  await page.getByLabel(/^Duration/).fill('60');
  await page.getByLabel('Capacity').fill('1');
  await page.getByLabel('Platform').fill('Zoom');
  await page.getByLabel(/^Meeting link/).fill('https://zoom.us/j/1234567890');
  await page.getByRole('button', { name: 'Schedule session' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Done.' })).toContainText('new SessionID');
  await page.getByRole('button', { name: 'See it in Training' }).click();

  await expect(page.getByRole('tab', { name: 'Training', selected: true })).toBeVisible();
  await expect(page.getByLabel('Tool')).toHaveValue(/\d+/);
  const session = panel(page, 'Upcoming sessions').getByRole('row', { name: new RegExp(SESSION) });
  await expect(session).toContainText('Online · Zoom');
  await expect(session).toContainText('1 of 1');
  // The dean has not registered, so the meeting link stays hidden.
  await expect(session.getByRole('link')).toHaveCount(0);
});

test('7. instructor registers and gets the meeting link', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openInnovation(page);
  await openTab(page, 'Training');
  await page.getByLabel('Tool').selectOption({ label: TOOL });

  const sessions = panel(page, 'Upcoming sessions');
  await sessions.getByRole('button', { name: `Register for ${SESSION}` }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Done.' })).toContainText('Remaining seats: 0');
  const session = sessions.getByRole('row', { name: new RegExp(SESSION) });
  await expect(session).toContainText('Registered');
  await expect(session.getByRole('link', { name: 'Meeting link' })).toHaveAttribute('href', 'https://zoom.us/j/1234567890');
  await expect(panel(page, 'My training').getByRole('row', { name: new RegExp(SESSION) })).toContainText('Scheduled');
});

test('8. a teaching assistant finds the session full', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.ta);
  await openInnovation(page);
  // Training is the only Innovation tab a TA has.
  await expect(page.getByRole('tab')).toHaveText(['Training']);
  await page.getByLabel('Tool').selectOption({ label: TOOL });

  const session = panel(page, 'Upcoming sessions').getByRole('row', { name: new RegExp(SESSION) });
  await expect(session).toContainText('Full');
  await expect(session.getByRole('button')).toHaveCount(0);
});

test('9. instructor cancels, and the seat opens again', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.instructor);
  await openInnovation(page);
  await openTab(page, 'Training');
  await page.getByLabel('Tool').selectOption({ label: TOOL });

  await panel(page, 'My training').getByRole('button', { name: `Cancel registration for ${SESSION}` }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Done.' })).toContainText('cancelled');
  await expect(panel(page, 'My training').getByRole('row', { name: new RegExp(SESSION) })).toHaveCount(0);
  const session = panel(page, 'Upcoming sessions').getByRole('row', { name: new RegExp(SESSION) });
  await expect(session).toContainText('1 of 1');
  await expect(session.getByRole('button', { name: `Register for ${SESSION}` })).toBeVisible();
});

test.describe('Each member sees only their own Innovation views', () => {
  const cases: [string, string, string[]][] = [
    ['a teaching assistant', ACCOUNTS.ta, ['Training']],
    ['an instructor', ACCOUNTS.instructor, ['My initiatives', 'Training']],
    ['a dean', ACCOUNTS.dean, ['Initiative approvals', 'Training', 'Schedule training']],
    ['university management', ACCOUNTS.management, ['Training']],
  ];

  for (const [who, email, expected] of cases) {
    test(`${who} sees exactly ${expected.join(', ')}`, async ({ page, context }) => {
      await signIn(context, email);
      await openInnovation(page);

      await expect(page.getByRole('tab')).toHaveText(expected);
    });
  }
});

test('the server refuses what the pages do not offer', async ({ context }) => {
  await signIn(context, ACCOUNTS.instructor);

  // Only deans schedule training.
  const schedule = await context.request.post('/api/innovation/training/sessions', {
    data: { toolID: 2, title: 'Not allowed', sessionDate: '2030-01-01', capacity: 5, mode: 'Online', platform: 'Zoom' },
  });
  expect(schedule.status()).toBe(403);

  // A past session cannot be joined, and the refusal carries the reason and the fix.
  const past = await context.request.post('/api/innovation/training/sessions/1/register', { data: {} });
  expect(past.status()).toBe(400);
  expect(await past.json()).toMatchObject({ reason: 'Session 1 is in the past.', steps: expect.any(String) });

  // The template's unused, unchecked copies are gone; the role-checked versions live elsewhere.
  for (const removed of ['university-dashboard', 'escalated', 'tools/adoption-report']) {
    expect((await context.request.get(`/api/innovation/${removed}`)).status(), removed).toBe(404);
  }
});
