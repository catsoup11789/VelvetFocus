import { expect, test } from '@playwright/test';

const api = process.env['PHASE3_TEST_API'];
test.skip(!api, 'Set PHASE3_TEST_API to an isolated local API for the real MongoDB workflow.');

test('accounts remain isolated across signup, sign-out, login, and session operations', async ({ page }) => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const firstEmail = `release-a-${suffix}@example.test`;
  const secondEmail = `release-b-${suffix}@example.test`;
  const password = 'release-test-password';
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) });
  });
  const signup = async (email: string) => {
    await page.goto('/auth/signup');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
  };
  await signup(firstEmail);
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Private release session');
  const create = page.waitForResponse((response) => response.url().includes('/api/sessions') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save session' }).click();
  const created = await (await create).json() as { session: { id: string } };
  await expect(page.getByText('Private release session', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signup(secondEmail);
  await page.getByRole('link', { name: /session history|history/i }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  const access = await page.evaluate(async (id) => {
    const results = [];
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const response = await fetch(`/api/sessions/${id}`, {
        method,
        headers: {
          Authorization: `Bearer ${sessionStorage.getItem('velvetfocus.access-token')}`,
          ...(method === 'PATCH' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(method === 'PATCH' ? { body: JSON.stringify({ taskName: 'Unauthorized' }) } : {}),
      });
      results.push(response.status);
    }
    return results;
  }, created.session.id);
  expect(access).toEqual([404, 404, 404]);
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Email address').fill(firstEmail);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: /log\s?in/i }).click();
  await expect(page.getByRole('heading', { name: 'Make room for focus.' })).toBeVisible();
  await page.getByRole('link', { name: /view session history/i }).click();
  await expect(page.getByText('Private release session', { exact: true }).filter({ visible: true })).toBeVisible();
});
