import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';

const user = {
  id: 'guest-account', username: 'River', email: 'river@example.test',
  categories: ['Coding'],
  preferences: {
    focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15,
    selectedTrack: 'chapter-by-lamplight', audioMode: 'focus', theme: 'dark',
  },
};

async function setup(page: Page): Promise<void> {
  await page.clock.install();
  await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ json: { token: 'guest-test-token', user } }),
  );
  await page.route('**/api/auth/register', (route) =>
    route.fulfill({ status: 201, json: { token: 'guest-test-token', user } }),
  );
}

async function completeFocus(page: Page, task: string): Promise<void> {
  await page.getByLabel('Task name').fill(task);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward('25:01');
  await expect(page.getByText('Your session is saved on this device.', { exact: false })).toBeVisible();
}

test('guests can use focus and audio without account pages or local history', async ({ page }) => {
  await setup(page);
  await page.goto('/auth/login');
  await page.getByRole('link', { name: 'Try as a guest' }).click();
  await expect(page).toHaveURL(/\/guest$/);
  const badge = page.getByText('Guest mode', { exact: true });
  const badgeBox = (await badge.boundingBox())!;
  const headingBox = (await page.getByRole('heading', { name: 'Make room for focus.' }).boundingBox())!;
  expect(headingBox.y - (badgeBox.y + badgeBox.height)).toBeGreaterThanOrEqual(17);
  await expect(badge).toHaveCSS('border-radius', '999px');
  const nav = page.getByRole('navigation', { name: 'Guest navigation' });
  for (const name of ['Focus', 'Sign in', 'Create account']) await expect(nav.getByRole('link', { name })).toBeVisible();
  for (const name of ['History', 'Stats', 'Preferences']) await expect(page.getByRole('link', { name })).toHaveCount(0);
  await expect(page.getByText('Today’s sessions')).toHaveCount(0);
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () =>
    (await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id }) => id),
  );
  expect(violations).toEqual([]);
  await page.getByLabel('Task name').fill('Read');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward('25:01');
  await expect(page.getByText('Your session is saved on this device.', { exact: false })).toBeVisible();
  await page.getByRole('status', { name: 'Save your guest sessions' }).getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('status', { name: 'Save your guest sessions' })).toHaveCount(0);
  for (const path of ['/stats', '/history', '/preferences']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/auth\/login/);
  }
});

for (const mode of ['login', 'signup'] as const) {
  test(`completed guest sessions transfer after ${mode}, with retry and stable IDs`, async ({ page }) => {
    await setup(page);
    let attempts = 0;
    const sent: { completionId: string; taskName: string }[] = [];
    await page.route('**/api/sessions**', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } });
      sent.push(route.request().postDataJSON());
      attempts++;
      return route.fulfill(attempts === 1 ? { status: 503 } : { status: 201, json: { session: {} } });
    });
    await page.goto('/guest');
    await completeFocus(page, 'First');
    await page.getByRole('button', { name: 'Focus', exact: true }).click();
    await completeFocus(page, 'Second');
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('velvetfocus.guest-session.')).length)).toBe(2);
    await page.reload();
    const nav = page.getByRole('navigation', { name: 'Guest navigation' });
    await nav.getByRole('link', { name: mode === 'login' ? 'Sign in' : 'Create account' }).click();
    await page.getByLabel('Email address').fill('river@example.test');
    await page.getByLabel('Password', { exact: true }).fill('test-password');
    await page.getByRole('button', { name: mode === 'login' ? 'Login' : 'Create account' }).click();
    await expect(page.getByRole('alert')).toContainText('couldn’t transfer your guest sessions');
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('velvetfocus.guest-session.')).length)).toBe(2);
    await page.getByRole('button', { name: 'Retry transfer' }).click();
    await expect.poll(() => sent.length).toBe(3);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('velvetfocus.guest-session.')).length)).toBe(0);
    expect(sent[0]!.completionId).toBe(sent[1]!.completionId);
    expect(new Set(sent.slice(1).map((entry) => entry.taskName))).toEqual(new Set(['First', 'Second']));
    await page.reload();
    await expect.poll(() => sent.length).toBe(3);
  });
}

test('a guest session that failed to save can be retried', async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key.startsWith('velvetfocus.guest-session.') &&
          !(window as Window & { allowGuestStorage?: boolean }).allowGuestStorage) {
        throw new DOMException('Storage full', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  });
  await page.goto('/guest');
  await page.getByLabel('Task name').fill('Save later');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.clock.fastForward('25:01');
  await expect(page.getByRole('alert')).toContainText('couldn’t be saved on this device');
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeDisabled();
  await page.getByRole('navigation', { name: 'Guest navigation' }).getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('won’t transfer to an account');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/guest$/);
  await page.evaluate(() => { (window as Window & { allowGuestStorage?: boolean }).allowGuestStorage = true; });
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect(page.getByText('Your session is saved on this device.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
});

test('failed transfers stay assigned to the first account', async ({ page }) => {
  await setup(page);
  let activeUser = user;
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: activeUser } }));
  await page.route('**/api/auth/login', (route) => route.fulfill({ json: { token: activeUser.id, user: activeUser } }));
  let fail = true;
  let saves = 0;
  await page.route('**/api/sessions**', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } });
    saves++;
    return route.fulfill(fail ? { status: 503 } : { status: 201, json: { session: {} } });
  });
  await page.goto('/guest');
  await completeFocus(page, 'Private guest task');
  await page.getByRole('button', { name: 'Focus', exact: true }).click();
  await completeFocus(page, 'Another private task');
  await page.getByRole('navigation', { name: 'Guest navigation' }).getByRole('link', { name: 'Sign in' }).click();
  const login = async () => {
    await page.getByLabel('Email address').fill('river@example.test');
    await page.getByLabel('Password', { exact: true }).fill('test-password');
    await page.getByRole('button', { name: 'Login' }).click();
  };
  const signOut = async () => {
    await page.getByRole('link', { name: 'Preferences', exact: true }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
  };
  await login();
  await expect(page.getByRole('alert')).toContainText('couldn’t transfer your guest sessions');
  await signOut();
  activeUser = { ...user, id: 'another-account' };
  fail = false;
  await login();
  await expect(page.getByRole('alert')).toContainText('waiting for the account that first tried');
  expect(saves).toBe(1);
  await signOut();
  activeUser = user;
  await login();
  await expect.poll(() => saves).toBe(3);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('velvetfocus.guest-session.')).length)).toBe(0);
});
