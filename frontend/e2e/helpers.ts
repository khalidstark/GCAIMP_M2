import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

export const PASSWORD = 'Password123!';

/** Seeded accounts from Insertions.sql. Each one holds the roles the spec gives them. */
export const ACCOUNTS = {
  instructor: 'ahmed.nabil@giu-uni.de',
  reviewer: 'laila.mostafa@giu-uni.de',
  dean: 'hany.elsayed@giu-uni.de',
  management: 'hossam.kamel@giu-uni.de',
  ta: 'youssef.samir@giu-uni.de',
  instructorAndReviewer: 'nour.adel@giu-uni.de',
} as const;

/** There is no sign-in page yet, so tests sign in through the API and the browser reuses the cookie. */
export async function signIn(context: BrowserContext, email: string) {
  const response = await context.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(response.ok(), `sign in as ${email}`).toBeTruthy();
}

/** Opens Curriculum through the sidebar, the way a member would. */
export async function openCurriculum(page: Page) {
  await page.goto('/');
  await page.locator('.side-nav').getByRole('button', { name: /^Curriculum/ }).click();
  await expect(page.getByRole('tablist', { name: 'Curriculum views' })).toBeVisible();
}

export async function openView(page: Page, name: string) {
  await page.getByRole('tab', { name }).click();
  await expect(page.getByRole('tab', { name, selected: true })).toBeVisible();
}

/** The list row whose text contains the given fragment. */
export function rowWith(page: Page, text: string): Locator {
  return page.locator('.cur-row').filter({ hasText: text });
}

export async function expandRow(row: Locator) {
  const toggle = row.locator('button.faculty-main');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** A success notice. Every successful action in the workflow shows one. */
export async function expectDone(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Done.' })).toBeVisible();
}

/** A failure notice must carry the reason and the steps to fix it, not only a message. */
export async function expectError(page: Page, reason: string) {
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(reason);
  await expect(alert).toContainText('How to fix:');
}
