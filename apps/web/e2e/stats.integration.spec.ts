import { expect, test } from '@playwright/test';

const api = process.env['PHASE3_TEST_API'];
test.skip(!api, 'Set PHASE3_TEST_API to an isolated local API for the real MongoDB workflow.');

test('stats reflect a real session after creation and deletion', async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }),
    });
  });
  await page.goto('/auth/signup');
  await page
    .getByLabel('Email address')
    .fill(`stats-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Analytics session');
  await page.getByLabel('Category (required)').click();
  await page.getByRole('option', { name: 'General' }).click();
  await page.getByLabel('Duration in minutes (required)').fill('60');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(
    page.getByText('Analytics session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByText('1 completed session')).toBeVisible();
  await expect(page.getByText('General', { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('1 completed session')).toBeVisible();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page
    .getByRole('button', { name: 'Edit Analytics session' })
    .filter({ visible: true })
    .click();
  await page.getByLabel('Duration in minutes (required)').fill('90');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session updated.' })).toBeVisible();
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByText('1.5', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page
    .getByRole('button', { name: 'Delete Analytics session' })
    .filter({ visible: true })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete session' }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByText('0 completed sessions')).toBeVisible();
});
