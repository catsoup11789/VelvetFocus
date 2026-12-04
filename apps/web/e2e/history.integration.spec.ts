import { expect, test } from '@playwright/test';

const api = process.env['PHASE3_TEST_API'];
test.skip(!api, 'Set PHASE3_TEST_API to an isolated local API for the real MongoDB workflow.');

test('real account and session workflow persists after refresh', async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }),
    });
  });
  await page.goto('/auth/signup');
  await page
    .getByLabel('Email address')
    .fill(`phase3-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Real saved session');
  await page.getByLabel('Category (required)').selectOption('General');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(
    page.getByText('Real saved session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.getByLabel('Category', { exact: true }).selectOption('General');
  await page.getByLabel('Search by task name').fill('Real saved');
  await expect(page.locator('.history-summary').getByText('1 session')).toBeVisible();
  await page.getByLabel('Search by task name').fill('not found');
  await expect(page.getByRole('heading', { name: 'No sessions match these filters.' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(
    page.getByText('Real saved session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('Real saved session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Edit Real saved session' })
    .filter({ visible: true })
    .click();
  await page.getByLabel('Task name (required)').fill('Updated real session');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(
    page.getByText('Updated real session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: 'Delete Updated real session' })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
});
