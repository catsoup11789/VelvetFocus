import { expect, test } from '@playwright/test';
import { openHistoryFilters } from './history-filters';

const api = process.env['PHASE3_TEST_API'];
test.skip(!api, 'Set PHASE3_TEST_API to an isolated local API for the real MongoDB workflow.');

test('signup creates an account whose completed timer persists in history', async ({ page }) => {
  await page.clock.install();
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) });
  });
  await page.goto('/auth/signup');
  await page.getByLabel('Email address').fill(`timer-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`);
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
  const savedSession = page.locator('main').getByText('Timer persisted session', { exact: true }).filter({ visible: true });
  await expect(savedSession).toBeVisible();
  await page.reload();
  await expect(savedSession).toBeVisible();
});

for (const mode of ['signup', 'login'] as const) {
  test(`guest sessions transfer once into a real account after ${mode}`, async ({ page, request }) => {
    const email = `guest-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
    const password = 'guest-test-password';
    if (mode === 'login') {
      const registration = await request.post(`${api}/api/auth/register`, { data: { email, password } });
      expect(registration.status()).toBe(201);
    }
    await page.clock.install();
    let hideFirstResponse = true;
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}` });
      if (mode === 'login' && hideFirstResponse && url.pathname === '/api/sessions' && route.request().method() === 'POST') {
        expect(response.status()).toBe(201);
        hideFirstResponse = false;
        await route.fulfill({ status: 503 });
      } else {
        await route.fulfill({ response });
      }
    });
    await page.goto('/guest');
    await page.getByLabel('Task name').fill('Guest work');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.fastForward('25:01');
    await expect(page.getByText('Your session is saved on this device.', { exact: false })).toBeVisible();
    await page.getByRole('navigation', { name: 'Guest navigation' })
      .getByRole('link', { name: mode === 'login' ? 'Sign in' : 'Create account' }).click();
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: mode === 'login' ? 'Login' : 'Create account' }).click();
    if (mode === 'login') {
      await expect(page.getByRole('alert')).toContainText('couldn’t transfer your guest sessions');
      await page.getByRole('button', { name: 'Retry transfer' }).click();
    }
    await expect.poll(() => page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith('velvetfocus.guest-session.')).length,
    )).toBe(0);
    const count = await page.evaluate(async () => {
      const response = await fetch('/api/sessions', {
        headers: { Authorization: `Bearer ${localStorage.getItem('velvetfocus.access-token')}` },
      });
      if (!response.ok) throw new Error(`Failed to load sessions: ${response.status}`);
      const data = await response.json() as { sessions: { taskName: string }[] };
      return data.sessions.filter((session) => session.taskName === 'Guest work').length;
    });
    expect(count).toBe(1);
    await page.reload();
    const persistedCount = await page.evaluate(async () => {
      const response = await fetch('/api/sessions', {
        headers: { Authorization: `Bearer ${localStorage.getItem('velvetfocus.access-token')}` },
      });
      if (!response.ok) throw new Error(`Failed to load sessions: ${response.status}`);
      const data = await response.json() as { sessions: { taskName: string }[] };
      return data.sessions.filter((session) => session.taskName === 'Guest work').length;
    });
    expect(persistedCount).toBe(1);
  });
}

test('real account sessions can be created, filtered, edited, deleted, and reloaded', async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) });
  });
  await page.goto('/auth/signup');
  await page.getByLabel('Email address').fill(`phase3-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Real saved session');
  await page.getByLabel('Category (required)').click();
  await page.getByRole('option', { name: 'General' }).click();
  await page.getByLabel('Date', { exact: true }).fill('Feb 29, 2024');
  await page.getByLabel('Time (AM/PM)').fill('1:25 PM');
  const create = page.waitForResponse((response) =>
    response.url().includes('/api/sessions') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save session' }).click();
  const created = await (await create).json() as { session: { completedAt: string } };
  expect(created.session.completedAt).toBe(await page.evaluate(() => new Date('2024-02-29T13:25').toISOString()));
  await expect(page.getByText('Real saved session', { exact: true }).filter({ visible: true })).toBeVisible();
  await openHistoryFilters(page);
  await page.getByLabel('Category', { exact: true }).click();
  await page.getByRole('option', { name: 'General' }).click();
  await page.getByLabel('Search by task name').fill('Real saved');
  await expect(page.locator('.history-summary').getByText('1 session')).toBeVisible();
  await page.getByLabel('Search by task name').fill('not found');
  await expect(page.getByRole('heading', { name: 'No sessions match these filters.' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  const savedSession = page.getByText('Real saved session', { exact: true }).filter({ visible: true });
  await expect(savedSession).toBeVisible();
  await page.reload();
  await expect(savedSession).toBeVisible();
  await page.getByRole('button', { name: 'Edit Real saved session' }).filter({ visible: true }).click();
  await page.getByLabel('Task name (required)').fill('Updated real session');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Updated real session', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Updated real session' }).filter({ visible: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete session' }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
});

test('accounts remain isolated after sign-out, login, and session operations', async ({ page }) => {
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
          Authorization: `Bearer ${localStorage.getItem('velvetfocus.access-token')}`,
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

test('real session changes update statistics and survive reloads', async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${api}${url.pathname}${url.search}` }) });
  });
  await page.goto('/auth/signup');
  await page.getByLabel('Email address').fill(`stats-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Analytics session');
  await page.getByLabel('Category (required)').click();
  await page.getByRole('option', { name: 'General' }).click();
  await page.getByLabel('Duration in minutes (required)').fill('60');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Analytics session', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByText('1 completed session')).toBeVisible();
  await expect(page.getByText('General', { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('1 completed session')).toBeVisible();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page.getByRole('button', { name: 'Edit Analytics session' }).filter({ visible: true }).click();
  await page.getByLabel('Duration in minutes (required)').fill('90');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session updated.' })).toBeVisible();
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByText('1.5', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: /session history|history/i }).click();
  await page.getByRole('button', { name: 'Delete Analytics session' }).filter({ visible: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete session' }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(page.getByText('0 completed sessions')).toBeVisible();
});
