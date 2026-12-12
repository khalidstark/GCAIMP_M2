import { expect, test } from '@playwright/test';
import { ACCOUNTS, openCurriculum, signIn } from './helpers';

// Read-only checks, so they can run in any order.
test.describe('Each member sees only their own curriculum views', () => {
  const cases: [string, string, string[]][] = [
    ['a teaching assistant', ACCOUNTS.ta, ['Catalog']],
    ['an instructor', ACCOUNTS.instructor, ['Catalog', 'My proposals']],
    ['a reviewer', ACCOUNTS.reviewer, ['Catalog', 'Review queue']],
    ['a dean', ACCOUNTS.dean, ['Catalog', 'Approvals', 'Versions']],
    ['university management', ACCOUNTS.management, ['Catalog', 'Escalations']],
    ['an instructor who also reviews', ACCOUNTS.instructorAndReviewer, ['Catalog', 'My proposals', 'Review queue']],
  ];

  for (const [who, email, expected] of cases) {
    test(`${who} sees exactly ${expected.join(', ')}`, async ({ page, context }) => {
      await signIn(context, email);
      await openCurriculum(page);

      await expect(page.getByRole('tab')).toHaveText(expected);
    });
  }
});

test('a dashboard card opens the matching curriculum view', async ({ page, context }) => {
  await signIn(context, ACCOUNTS.dean);
  await page.goto('/');
  await page.locator('.side-nav').getByRole('button', { name: /^Dashboard/ }).click();

  await page.getByRole('button', { name: /Pending approvals/ }).click();

  await expect(page.getByRole('tab', { name: 'Approvals', selected: true })).toBeVisible();
});
