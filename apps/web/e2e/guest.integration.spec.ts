import { expect, test } from '@playwright/test';

const api = process.env['PHASE3_TEST_API'];
test.skip(!api, 'Set PHASE3_TEST_API to an isolated local API for the real MongoDB workflow.');

for (const mode of ['signup', 'login'] as const) {
  test(`guest sessions are saved once to a real account after ${mode}`, async ({ page, request }) => {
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
        headers: { Authorization: `Bearer ${sessionStorage.getItem('velvetfocus.access-token')}` },
      });
      if (!response.ok) throw new Error(`Failed to load sessions: ${response.status}`);
      const data = await response.json() as { sessions: { taskName: string }[] };
      return data.sessions.filter((session) => session.taskName === 'Guest work').length;
    });
    expect(count).toBe(1);
    await page.reload();
    const persistedCount = await page.evaluate(async () => {
      const response = await fetch('/api/sessions', {
        headers: { Authorization: `Bearer ${sessionStorage.getItem('velvetfocus.access-token')}` },
      });
      if (!response.ok) throw new Error(`Failed to load sessions: ${response.status}`);
      const data = await response.json() as { sessions: { taskName: string }[] };
      return data.sessions.filter((session) => session.taskName === 'Guest work').length;
    });
    expect(persistedCount).toBe(1);
  });
}
