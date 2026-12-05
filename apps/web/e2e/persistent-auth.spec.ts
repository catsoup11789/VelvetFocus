import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const user = {
  id: 'persistent-user', username: 'River', email: 'river@example.test', categories: ['Coding'],
  preferences: {
    focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15,
    selectedTrack: 'chapter-by-lamplight', audioMode: 'mute', theme: 'dark',
  },
};

async function mockApi(context: BrowserContext): Promise<void> {
  await context.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: false } }));
  await context.route('**/api/auth/login', (route) => route.fulfill({ json: { token: 'persistent-token', user } }));
  await context.route('**/api/auth/register', (route) => route.fulfill({ status: 201, json: { token: 'persistent-token', user } }));
  await context.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await context.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page).toHaveURL(/\/focus$/);
}

test('sign-in survives closing the page and explicit sign-out prevents reopening it', async ({ context, page }) => {
  await mockApi(context);
  await signIn(page);
  expect(await page.evaluate(() => ({
    persistent: localStorage.getItem('velvetfocus.access-token'),
    session: sessionStorage.getItem('velvetfocus.access-token'),
  }))).toEqual({ persistent: 'persistent-token', session: null });
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/');
  await expect(reopened).toHaveURL(/\/focus$/);
  await expect(reopened.getByRole('heading', { name: 'Make room for focus.' })).toBeVisible();
  await reopened.getByRole('link', { name: 'Preferences', exact: true }).click();
  await reopened.getByRole('button', { name: 'Sign out' }).click();
  await expect(reopened).toHaveURL(/\/auth\/login$/);
  expect(await reopened.evaluate(() => localStorage.getItem('velvetfocus.access-token'))).toBeNull();
  await reopened.close();
  const afterSignOut = await context.newPage();
  await afterSignOut.goto('/focus');
  await expect(afterSignOut).toHaveURL(/\/auth\/login/);
});

test('signup persists sign-in after the page closes', async ({ context, page }) => {
  await mockApi(context);
  await page.goto('/auth/signup');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/preferences$/);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/focus');
  await expect(reopened.getByRole('heading', { name: 'Make room for focus.' })).toBeVisible();
});

test('reports when the browser cannot store a sign-in', async ({ context, page }) => {
  await mockApi(context);
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === 'velvetfocus.access-token') {
        throw new DOMException('Storage full', 'QuotaExceededError');
      }
      return setItem.call(this, key, value);
    };
  });
  await page.goto('/auth/login');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByRole('alert')).toContainText('Your browser couldn’t save your sign-in.');
  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('expired sessions return to sign-in without treating network errors as expiry', async ({ context, page }) => {
  await mockApi(context);
  await signIn(page);
  await context.unroute('**/api/users/me');
  await context.route('**/api/users/me', (route) => route.fulfill({ status: 503 }));
  await page.goto('/preferences');
  await expect(page).toHaveURL(/\/preferences$/);
  expect(await page.evaluate(() => localStorage.getItem('velvetfocus.access-token'))).toBe('persistent-token');
  await context.unroute('**/api/users/me');
  await context.route('**/api/users/me', (route) => route.fulfill({
    status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'Your session has expired.' } },
  }));
  await page.reload();
  await expect(page).toHaveURL(/\/auth\/login\?session=expired/);
  await expect(page.getByText('Your session has expired. Sign in again to continue.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('velvetfocus.access-token'))).toBeNull();
});

test('sign-out in another tab stops the timer and clears the active session', async ({ context, page }) => {
  await mockApi(context);
  await signIn(page);
  await page.getByLabel('Task name').fill('Working');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const other = await context.newPage();
  await other.goto('/preferences');
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/auth\/login\?session=changed/);
  await expect(page.getByText('Your sign-in changed in another tab. Sign in again to continue here.')).toBeVisible();
  const timer = await page.evaluate(() => JSON.parse(sessionStorage.getItem('velvetfocus.timer.persistent-user')!));
  expect(timer.deadline).toBeNull();
});

test('a different account signed in in another tab does not inherit the active timer', async ({ context, page }) => {
  await mockApi(context);
  await signIn(page);
  await page.getByLabel('Task name').fill('Private work');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const other = await context.newPage();
  await other.goto('/auth/login');
  await other.evaluate(() => localStorage.setItem('velvetfocus.access-token', 'other-account-token'));
  await expect(page).toHaveURL(/\/auth\/login\?session=changed/);
  const stored = await page.evaluate(() => ({
    token: localStorage.getItem('velvetfocus.access-token'),
    timer: JSON.parse(sessionStorage.getItem('velvetfocus.timer.persistent-user')!),
  }));
  expect(stored.token).toBe('other-account-token');
  expect(stored.timer.deadline).toBeNull();
});

test('existing session tokens migrate to persistent storage', async ({ context, page }) => {
  await mockApi(context);
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'legacy-token'));
  await page.goto('/focus');
  await expect(page.getByRole('heading', { name: 'Make room for focus.' })).toBeVisible();
  expect(await page.evaluate(() => ({
    persistent: localStorage.getItem('velvetfocus.access-token'),
    session: sessionStorage.getItem('velvetfocus.access-token'),
  }))).toEqual({ persistent: 'legacy-token', session: null });
});
