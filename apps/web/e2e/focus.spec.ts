import { expect, test } from '@playwright/test';
import axe from 'axe-core';

const user = {
  id: 'focus-user',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: {
    focusMinutes: 1,
    shortBreakMinutes: 2,
    longBreakMinutes: 3,
    selectedTrack: 'midnight-study',
    audioMode: 'mute',
  },
};

test('focus timer pauses, resumes, completes and retries saving without losing the session', async ({
  page,
}) => {
  let attempts = 0;
  const savedBodies: Array<{
    completionId: string;
    taskName: string;
    durationMinutes: number;
    isManual: boolean;
  }> = [];
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', async (route) => {
    if (route.request().method() === 'POST') {
      savedBodies.push(route.request().postDataJSON());
      attempts++;
      await route.fulfill(
        attempts === 1
          ? { status: 503, json: { error: { message: 'Unavailable' } } }
          : { status: 201, json: { session: { ...savedBodies[1], id: 'saved' } } },
      );
    } else {
      await route.fulfill({
        json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
      });
    }
  });
  await page.goto('/focus');
  await expect(page.getByText('01:00')).toBeVisible();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByText('Enter a task name.')).toBeVisible();
  await page.getByLabel('Task name').fill('Write tests');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:20');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByText('00:40')).toBeVisible();
  await page.clock.fastForward('00:30');
  await expect(page.getByText('00:40')).toBeVisible();
  await page.getByRole('button', { name: /start/i }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await page.clock.fastForward('00:41');
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await expect(page.getByText('02:00')).toBeVisible();
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session saved' })).toBeVisible();
  expect(savedBodies).toHaveLength(2);
  expect(savedBodies[0]).toMatchObject({
    taskName: 'Write tests',
    durationMinutes: 1,
    isManual: false,
  });
  expect(savedBodies[1]?.completionId).toBe(savedBodies[0]?.completionId);
});

test('focus screen supports keyboard navigation and reflows with accessible controls', async ({
  page,
}) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) =>
    route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    }),
  );
  await page.goto('/focus');
  await page.setViewportSize({ width: 320, height: 812 });
  await expect(page.getByLabel('Task name')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const result = await (window as Window & { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(({ id, help }) => ({ id, help }));
  });
  expect(violations).toEqual([]);
  await page.getByLabel('Task name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('audio follows the selected timer mode and can be muted', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) =>
    route.fulfill({
      json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
    }),
  );
  await page.route('**/api/sessions**', (route) =>
    route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    }),
  );
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Listen and focus');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('button', { name: 'During Breaks' }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Muted', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('timer continues across app navigation and skips do not save sessions', async ({ page }) => {
  let posts = 0;
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => {
    if (route.request().method() === 'POST') posts++;
    return route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    });
  });
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Navigation test');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: /view session history/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.getByText('00:40')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /skip/i }).click();
  await expect(page.getByText('02:00')).toBeVisible();
  expect(posts).toBe(0);
});
