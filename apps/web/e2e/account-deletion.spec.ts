import { expect, test } from '@playwright/test';
import axe from 'axe-core';

test('account deletion requires a password and final confirmation and clears account data', async ({ page }) => {
  const user = {
    id: 'delete-user', username: 'River', email: 'river@example.test', categories: ['Coding'],
    preferences: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, selectedTrack: 'random', audioMode: 'mute' },
  };
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
  let requests = 0;
  await page.route('**/api/users/me', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { user } });
    expect(route.request().method()).toBe('DELETE');
    requests++;
    expect(route.request().postDataJSON()).toEqual({ password: requests === 1 ? 'incorrect' : 'correct-password' });
    if (requests === 1) return route.fulfill({ status: 403, json: { error: { message: 'That password isn’t correct. Please try again.' } } });
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/preferences');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Enter your password.')).toBeVisible();
  expect(requests).toBe(0);
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('incorrect');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Permanently delete your account?' });
  await expect(confirmation).toContainText('can’t be undone');
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(password).toBeFocused();
  expect(requests).toBe(0);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('alert')).toContainText('That password isn’t correct');
  await expect(password).toBeFocused();
  await password.fill('correct-password');
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const result = await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(({ id }) => id);
  });
  expect(violations).toEqual([]);
  await page.evaluate(() => {
    sessionStorage.setItem('velvetfocus.timer.delete-user', 'private timer');
    sessionStorage.setItem('velvetfocus.audio.delete-user', 'private audio');
    sessionStorage.setItem('velvetfocus.audio-manual.delete-user', 'true');
    sessionStorage.setItem('velvetfocus.timer.someone-else', 'keep');
  });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(page.getByText('Account deleted.')).toBeVisible();
  expect(requests).toBe(2);
  const stored = await page.evaluate(() => ({
    token: sessionStorage.getItem('velvetfocus.access-token'),
    timer: sessionStorage.getItem('velvetfocus.timer.delete-user'),
    audio: sessionStorage.getItem('velvetfocus.audio.delete-user'),
    manual: sessionStorage.getItem('velvetfocus.audio-manual.delete-user'),
    other: sessionStorage.getItem('velvetfocus.timer.someone-else'),
  }));
  expect(stored).toEqual({ token: null, timer: null, audio: null, manual: null, other: 'keep' });
});
