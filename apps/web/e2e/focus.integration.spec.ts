import { expect, test } from '@playwright/test';

const api = process.env['PHASE3_TEST_API'];
test.skip(!api, 'Set PHASE3_TEST_API to an isolated local API for the real MongoDB workflow.');

test('a completed timer appears in persisted session history', async ({ page }) => {
  await page.clock.install();
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }),
    });
  });
  await page.goto('/auth/signup');
  await page
    .getByLabel('Email address')
    .fill(`timer-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
  await page.getByLabel('Focus Minutes (required)').fill('1');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByText('Preferences saved.')).toBeVisible();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await page.getByLabel('Task name').fill('Timer persisted session');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('01:01');
  await expect(page.getByRole('status').filter({ hasText: 'Session saved' })).toBeVisible();
  await page.getByRole('link', { name: /view session history/i }).click();
  await expect(
    page.locator('main').getByText('Timer persisted session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.locator('main').getByText('Timer persisted session', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
});
