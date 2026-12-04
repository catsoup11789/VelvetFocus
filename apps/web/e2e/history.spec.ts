import { expect, test } from '@playwright/test';
import axe from 'axe-core';

const profile = {
  id: 'user-1',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    selectedTrack: 'midnight-study',
    audioMode: 'focus',
  },
};

test('create, filter, edit and delete sessions accessibly', async ({ page }) => {
  const records: Array<{
    id: string;
    taskName: string;
    category: string;
    durationMinutes: number;
    notes: string;
    completedAt: string;
    isManual: boolean;
  }> = [];
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET') {
      const q = url.searchParams.get('q')?.toLowerCase() ?? '';
      const filtered = records.filter((row) => row.taskName.toLowerCase().includes(q));
      await route.fulfill({
        json: {
          sessions: filtered,
          total: filtered.length,
          totalMinutes: filtered.reduce((sum, row) => sum + row.durationMinutes, 0),
          page: 1,
          limit: 8,
          categories: [...new Set(records.map((row) => row.category))],
        },
      });
    } else if (request.method() === 'POST') {
      records.push({ id: '1', ...request.postDataJSON() });
      await route.fulfill({ status: 201, json: { session: records[0] } });
    } else if (request.method() === 'PATCH') {
      Object.assign(records[0]!, request.postDataJSON());
      await route.fulfill({ json: { session: records[0] } });
    } else {
      records.splice(0, 1);
      await route.fulfill({ status: 204 });
    }
  });
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Task name (required)')).toBeFocused();
  await page.getByLabel('Task name (required)').fill('Read a chapter');
  await page.getByLabel('Duration in minutes (required)').fill('0');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Enter a whole number from 1 to 240 minutes.')).toBeVisible();
  await page.getByLabel('Duration in minutes (required)').fill('30');
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const results = await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return results.violations.map(({ id }) => id);
  });

  expect(violations).toEqual([]);
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(
    page.getByText('Read a chapter', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  const pageViolations = await page.evaluate(async () => {
    const results = await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return results.violations.map(({ id }) => id);
  });
  expect(pageViolations).toEqual([]);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  const lightViolations = await page.evaluate(async () => {
    const results = await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return results.violations.map(({ id }) => id);
  });
  expect(lightViolations).toEqual([]);
  await page.reload();
  await expect(
    page.getByText('Read a chapter', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.getByLabel('Search by task name').fill('missing');
  await expect(
    page.getByRole('heading', { name: 'No sessions match these filters.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Edit Read a chapter' }).filter({ visible: true }).click();
  await page.getByLabel('Task name (required)').fill('Finished chapter');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(
    page.getByText('Finished chapter', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: 'Delete Finished chapter' })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test('history reports a retryable load error and restores focus after cancelling', async ({
  page,
}) => {
  let attempts = 0;
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => {
    attempts += 1;
    return attempts === 1
      ? route.fulfill({
          status: 503,
          json: { error: { message: 'Session service is unavailable.' } },
        })
      : route.fulfill({
          json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
        });
  });
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: 'Sessions didn’t load.' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  const add = page.getByRole('button', { name: 'Add Manual Session' });
  await add.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(add).toBeFocused();
});

test('mobile filter and action keyboard order follows the layout', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) =>
    route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    }),
  );
  await page.goto('/history');
  await page.getByLabel('Search by task name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Date range')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Add Manual Session' })).toBeFocused();
});

test('Escape cannot dismiss the editor while a save is in progress', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', async (route) => {
    if (route.request().method() === 'POST') {
      await pending;
      await route.fulfill({ status: 201, json: { session: {} } });
    } else {
      await route.fulfill({
        json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
      });
    }
  });
  await page.goto('/history');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Saving session');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  release();
  await expect(page.getByRole('dialog')).not.toBeVisible();
});
