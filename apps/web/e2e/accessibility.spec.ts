import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';
import { openHistoryFilters } from './history-filters';

const user = {
  id: 'accessibility-user',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    selectedTrack: 'midnight-study',
    audioMode: 'mute',
  },
};

async function setup(page: Page): Promise<void> {
  await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) =>
    route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    }),
  );
  await page.route('**/api/analytics/summary**', (route) =>
    route.fulfill({
      json: {
        totalMinutes: 0,
        sessionCount: 0,
        daily: [],
        categories: [],
        streak: 0,
        streakAsOf: '2026-03-08',
      },
    }),
  );
}

async function scan(page: Page): Promise<void> {
  const violations = await page.evaluate(async () => {
    const results = await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return results.violations.map(({ id, impact, nodes }) => ({
      id,
      impact,
      targets: nodes.map((node) => node.target),
    }));
  });
  expect(violations).toEqual([]);
}

for (const path of [
  '/auth/login',
  '/auth/signup',
  '/auth/forgot-password',
  '/auth/reset-sent',
  '/auth/reset-password?token=test-token',
  '/auth/reset-complete',
  '/preferences',
  '/focus',
  '/history',
  '/stats',
]) {
  test(`${path} has no detected WCAG A/AA violations in either theme`, async ({ page }) => {
    await setup(page);
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    if (path === '/focus') await expect(page.getByLabel('Task name')).toBeVisible();
    if (path === '/history') await expect(page.getByText('No sessions yet.')).toBeVisible();
    if (path === '/stats')
      await expect(page.getByText('No sessions in this week yet.')).toBeVisible();
    await page.addScriptTag({ content: axe.source });
    for (const theme of ['dark', 'light']) {
      await page.evaluate(
        (value) => document.documentElement.setAttribute('data-theme', value),
        theme,
      );
      await scan(page);
    }
  });
}

test('session editor supports keyboard focus containment, validation and return', async ({
  page,
}) => {
  await setup(page);
  await page.goto('/history');
  const add = page.getByRole('button', { name: 'Add Manual Session' });
  await add.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel('Task name (required)')).toBeFocused();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.querySelector('dialog')?.contains(document.activeElement)),
    ).toBe(true);
  }
  await page.getByRole('button', { name: 'Save session' }).focus();
  await page.keyboard.press('Enter');
  const task = page.getByLabel('Task name (required)');
  await expect(task).toHaveAttribute('aria-invalid', 'true');
  await expect(task).toHaveAttribute('aria-describedby', 'history-task-error');
  await page.addScriptTag({ content: axe.source });
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(add).toBeFocused();
});

test('open dropdowns remain accessible in both themes and inside the session editor', async ({ page }) => {
  await setup(page);
  await page.goto('/history');
  await openHistoryFilters(page);
  await page.addScriptTag({ content: axe.source });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.getByRole('combobox', { name: 'Date range' }).click();
    await scan(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Add Manual Session' }).click();
    await page.getByLabel('Task name (required)').fill('Dropdown accessibility');
    await page.getByRole('combobox', { name: 'Category (required)' }).click();
    await scan(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
});

test('open calendar has no detected WCAG A/AA violations in either theme', async ({ page }) => {
  await setup(page);
  await page.goto('/history');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByLabel('Task name (required)').fill('Calendar accessibility');
  await page.getByRole('button', { name: 'Choose date from calendar' }).click();
  await page.addScriptTag({ content: axe.source });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await scan(page);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose date from calendar' })).toBeFocused();
});

test('history filter calendars are accessible and fit a narrow screen', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/history');
  await openHistoryFilters(page);
  await page.getByRole('combobox', { name: 'Date range' }).click();
  await page.getByRole('option', { name: 'Choose dates' }).click();
  await page.addScriptTag({ content: axe.source });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    for (const name of ['Choose from date from calendar', 'Choose to date from calendar']) {
      await page.getByRole('button', { name }).click();
      await scan(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await page.keyboard.press('Escape');
    }
  }
});

test('validation errors are associated with fields on authentication, preferences and focus', async ({
  page,
}) => {
  await setup(page);
  await page.goto('/auth/login');
  await page.getByRole('button', { name: /log\s?in/i }).click();
  const email = page.getByLabel('Email address');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAttribute('aria-describedby', 'auth-email-error');
  await page.addScriptTag({ content: axe.source });
  await scan(page);

  await page.goto('/preferences');
  const minutes = page.getByLabel('Focus Minutes');
  await minutes.fill('121');
  await page.getByRole('button', { name: 'Save Preferences' }).click();
  await expect(minutes).toHaveAttribute('aria-invalid', 'true');
  await expect(minutes).toHaveAttribute('aria-describedby', /profile-focus-error/);
  await page.addScriptTag({ content: axe.source });
  await scan(page);

  await page.goto('/focus');
  await page.getByRole('button', { name: /start/i }).click();
  const task = page.getByLabel('Task name');
  await expect(task).toHaveAttribute('aria-invalid', 'true');
  await expect(task).toHaveAttribute('aria-describedby', 'focus-task-error');
  await page.addScriptTag({ content: axe.source });
  await scan(page);
});
