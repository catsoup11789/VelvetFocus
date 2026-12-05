import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';

declare global {
  interface Window {
    focusTimerSizes: Array<{ width: number; height: number }>;
  }
}

const user = {
  id: 'focus-user',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: {
    focusMinutes: 1,
    shortBreakMinutes: 2,
    longBreakMinutes: 3,
    selectedTrack: 'chapter-by-lamplight',
    audioMode: 'mute',
  },
};

async function mockFocus(page: Page): Promise<void> {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await mockEmptySessions(page);
}

async function mockEmptySessions(page: Page): Promise<void> {
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
}

async function mockSuccessfulSessionSave(page: Page): Promise<void> {
  await page.route('**/api/sessions**', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { session: {} } })
    : route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
}

async function captureFocusAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement) {
        (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio = this;
      }
      return play.call(this);
    };
  });
}

async function useDesktopPlatform(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Desktop browser' });
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 0 });
  });
}

async function expectAccessibleInBothThemes(page: Page): Promise<void> {
  await page.addScriptTag({ content: axe.source });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    const violations = await page.evaluate(async () => {
      const results = await (window as Window & { axe: typeof axe }).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return results.violations.map(({ id }) => id);
    });
    expect(violations).toEqual([]);
  }
}

async function observeTimerSizes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const sizes: Array<{ width: number; height: number }> = [];
    window.focusTimerSizes = sizes;
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.target.getBoundingClientRect();
        sizes.push({ width, height });
      }
    });
    const mutationObserver = new MutationObserver(() => {
      const circle = document.querySelector('.timer-circle');
      if (circle) {
        resizeObserver.observe(circle);
        mutationObserver.disconnect();
      }
    });
    mutationObserver.observe(document, { childList: true, subtree: true });
  });
}

for (const result of ['empty', 'two sessions', 'error'] as const) {
  test(`timer circle remains stable while today’s sessions load: ${result}`, async ({ page }) => {
    await observeTimerSizes(page);
    await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
    await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
    let releaseSessions!: () => void;
    const sessionsReady = new Promise<void>((resolve) => { releaseSessions = resolve; });
    await page.route('**/api/sessions**', async (route) => {
      await sessionsReady;
      if (result === 'error') {
        await route.fulfill({ status: 503, json: {} });
        return;
      }
      const sessions = result === 'empty' ? [] : [
        { id: 'one', taskName: 'Write notes', category: 'Coding', durationMinutes: 25, completedAt: '2026-03-08T12:00:00Z' },
        { id: 'two', taskName: 'Read book', category: 'Reading', durationMinutes: 30, completedAt: '2026-03-08T11:00:00Z' },
      ];
      await route.fulfill({
        json: { sessions, total: sessions.length, totalMinutes: sessions.length ? 55 : 0, page: 1, limit: 8, categories: [] },
      });
    });
    await page.goto('/focus');
    await expect(page.getByText('Loading today’s sessions…')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const ring = page.locator('.timer-circle');
    await expect(ring).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.focusTimerSizes.length)).toBeGreaterThan(0);
    releaseSessions();
    const today = page.getByRole('complementary', { name: 'Today’s sessions' });
    if (result === 'error') {
      await expect(today.getByRole('alert')).toBeVisible();
    } else if (result === 'empty') {
      await expect(today.getByText('No sessions yet today.')).toBeVisible();
    } else {
      await expect(today.getByText('Write notes')).toBeVisible();
    }
    await page.evaluate(() => new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const sizes = await page.evaluate(() => window.focusTimerSizes);
    const settled = (await ring.boundingBox())!;
    const stage = (await page.locator('.timer-stage').boundingBox())!;
    expect(settled.width).toBeCloseTo(page.viewportSize()!.width >= 1000 ? 320 : 208, 0);
    expect(settled.height).toBeCloseTo(settled.width, 0);
    expect(settled.width).toBeLessThanOrEqual(stage.width);
    expect(settled.height).toBeLessThanOrEqual(stage.height);
    for (const size of sizes) {
      expect(size.width).toBeCloseTo(settled.width, 0);
      expect(size.height).toBeCloseTo(settled.height, 0);
    }
  });
}

test('guest timer stays circular across responsive layouts and reload', async ({ page }) => {
  await page.goto('/guest');
  for (const width of [320, 768, 1000, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const ring = (await page.locator('.timer-circle').boundingBox())!;
    expect(ring.width).toBeCloseTo(width >= 1000 ? 320 : 208, 0);
    expect(ring.height).toBeCloseTo(ring.width, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await page.reload();
  await expect(page.locator('.timer-circle')).toBeVisible();
  expect((await page.locator('.timer-circle').boundingBox())!.width).toBeCloseTo(320, 0);
});

test('timer size is stable after navigating back to focus and reloading', async ({ page }) => {
  await mockFocus(page);
  await page.goto('/focus');
  const ring = page.locator('.timer-circle');
  await expect(ring).toBeVisible();
  const initial = (await ring.boundingBox())!.width;
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(ring).toBeVisible();
  expect((await ring.boundingBox())!.width).toBeCloseTo(initial, 0);
  await page.reload();
  await expect(ring).toBeVisible();
  expect((await ring.boundingBox())!.width).toBeCloseTo(initial, 0);
});

test('browser title follows the active timer across navigation, pauses, and breaks', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await mockSuccessfulSessionSave(page);
  await page.goto('/focus');
  await expect(page).toHaveTitle('Focus | VelvetFocus');
  await page.getByLabel('Task name').fill('Browser title');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page).toHaveTitle('01:00 · Focus | VelvetFocus');
  await page.clock.fastForward('00:10');
  await expect(page).toHaveTitle('00:50 · Focus | VelvetFocus');
  await page.getByRole('link', { name: /history/i }).first().click();
  await expect(page).toHaveTitle('00:50 · Focus | VelvetFocus');
  await page.reload();
  await expect(page).toHaveTitle('00:50 · Focus | VelvetFocus');
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page).toHaveTitle('Paused · 00:50 · Focus | VelvetFocus');
  await page.clock.fastForward('00:05');
  await expect(page).toHaveTitle('Paused · 00:50 · Focus | VelvetFocus');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:51');
  await expect(page).toHaveTitle('Focus | VelvetFocus');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page).toHaveTitle('02:00 · Short break | VelvetFocus');
  await page.clock.fastForward('00:10');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset timer' }).click();
  await expect(page).toHaveTitle('Focus | VelvetFocus');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page).toHaveTitle('02:00 · Short break | VelvetFocus');
  await page.clock.fastForward('02:01');
  await expect(page).toHaveTitle('Focus | VelvetFocus');
  await page.getByRole('button', { name: 'Long Break', exact: true }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page).toHaveTitle('03:00 · Long break | VelvetFocus');
  await page.clock.fastForward('00:10');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page).toHaveTitle('Paused · 02:50 · Long break | VelvetFocus');
  await page.reload();
  await expect(page).toHaveTitle('Paused · 02:50 · Long break | VelvetFocus');
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveTitle('Sign in | VelvetFocus');
});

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
  await mockFocus(page);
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
  await expect(page.getByRole('button', { name: 'Clear task' })).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await page.getByLabel('Task name').fill('Test');
  await expect(page.getByRole('button', { name: 'Clear task' })).toBeVisible();
  await page.getByLabel('Task name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Clear task' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('clear task keeps the category and timer progress while removing the saved task', async ({ page }) => {
  await page.clock.install();
  await mockFocus(page);
  await page.goto('/focus');
  const task = page.getByLabel('Task name');
  const category = page.getByRole('combobox', { name: 'Category' });
  const clear = page.getByRole('button', { name: 'Clear task' });
  await expect(clear).toHaveCount(0);
  await task.fill('Write');
  await expect(clear).toBeVisible();
  await task.fill('');
  await expect(clear).toHaveCount(0);
  await task.fill('Write');
  await category.click();
  await page.getByRole('option', { name: 'Reading', exact: true }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(clear).toHaveCount(0);
  await page.clock.fastForward('00:10');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(clear).toBeVisible();
  await task.fill('');
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(task).toBeEmpty();
  await expect(clear).toHaveCount(0);
  await expect(task).toBeFocused();
  await expect(category).toContainText('Reading');
  await expect(page.getByText('00:50')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Task cleared.' })).toBeVisible();
  await page.reload();
  await expect(task).toBeEmpty();
  await expect(category).toContainText('Reading');
  await expect(page.getByText('00:50')).toBeVisible();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByText('Enter a task name.')).toBeVisible();
});

test('timer confirmations appear as temporary toasts', async ({ page }) => {
  await page.clock.install();
  await mockFocus(page);
  await page.goto('/focus');
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    const status = page.locator('app-toast').getByRole('status');
    const toast = page.locator('app-toast .toast');
    await expect(status).toBeVisible();
    await expect(status).toContainText('Timer reset.');
    const position = await page.locator('app-toast .toast-region').evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, bottom: window.innerHeight - box.bottom };
    });
    expect(position.left).toBeCloseTo(16, 0);
    expect(position.bottom).toBeCloseTo(16, 0);
    await page.clock.fastForward(3000);
    await expect(status).toContainText('Timer reset.');
    await page.clock.fastForward(1500);
    await expect(toast).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }

  const reset = page.getByRole('button', { name: 'Reset', exact: true });
  await reset.click();
  const dismiss = page.getByRole('button', { name: 'Dismiss notification' });
  await dismiss.focus();
  await page.clock.fastForward(5000);
  await expect(dismiss).toBeVisible();
  await dismiss.press('Enter');
  await expect(dismiss).toHaveCount(0);
  await expect(reset).toBeFocused();
});

test('toast animates in and out without blocking a new notification', async ({ page }) => {
  await mockFocus(page);
  await page.goto('/focus');
  const reset = page.getByRole('button', { name: 'Reset', exact: true });
  await reset.click();
  const toast = page.locator('app-toast .toast');
  await expect(toast).toHaveCSS('animation-name', /toast-enter$/);

  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  const leaving = page.locator('app-toast .toast-leaving');
  await expect(leaving).toHaveAttribute('inert', '');
  await expect(leaving).toHaveAttribute('aria-hidden', 'true');
  await expect(leaving).toHaveCSS('pointer-events', 'none');
  const duration = await leaving.evaluate((element) => {
    const exit = element.getAnimations().find((animation) => !(animation instanceof CSSAnimation));
    if (!exit) throw new Error('Toast exit animation was not started');
    exit.pause();
    return exit.effect?.getTiming().duration;
  });
  expect(duration).toBe(180);
  await reset.click();
  await expect(page.locator('app-toast').getByRole('status')).toContainText('Timer reset.');
  await expect(page.locator('app-toast').getByRole('status')).toHaveCount(1);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(toast).toHaveCount(0);
  await reset.click();
  await expect(toast).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(toast).toHaveCount(0);
});

test('timer ring tracks elapsed progress, pause, reset, and timer changes', async ({ page }) => {
  await page.clock.install();
  await mockFocus(page);
  await page.goto('/focus');
  const ring = page.locator('.timer-circle');
  const progress = () => ring.evaluate((el) => Number.parseFloat(el.style.getPropertyValue('--timer-progress')));
  await expect.poll(progress).toBe(0);
  await page.getByLabel('Task name').fill('Progress');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:15');
  await expect.poll(progress).toBeCloseTo(25, 0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward('00:10');
  await expect.poll(progress).toBeCloseTo(25, 0);
  await page.reload();
  await expect.poll(progress).toBeCloseTo(25, 0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset timer' }).click();
  await expect.poll(progress).toBe(0);
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await expect(ring).toHaveClass(/timer-circle--break/);
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('01:00');
  await expect.poll(progress).toBeCloseTo(50, 0);
  await page.clock.fastForward('01:01');
  await expect(ring).not.toHaveClass(/timer-circle--break/);
  await expect.poll(progress).toBe(0);
});

test('focus cycle explains progress and the next timer', async ({ page }) => {
  await page.clock.install();
  await mockFocus(page);
  await page.goto('/focus');
  const cycle = page.locator('.timer-cycle');
  await expect(cycle).toContainText('Focus session 1 of 4');
  await expect(cycle).toContainText('Short break next');
  await expect(cycle).toContainText('After every 4 completed focus sessions, it’s time for a longer break.');
  await expect(cycle.locator('.timer-cycle__step--completed')).toHaveCount(0);
  await expect(cycle.locator('.timer-cycle__step--current')).toHaveCount(1);
  await page.getByLabel('Task name').fill('Cycle');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('01:01');
  await expect(cycle).toContainText('Short break');
  await expect(cycle).toContainText('Focus session 2 of 4 next');
  await expect(cycle.locator('.timer-cycle__step--completed')).toHaveCount(1);
});

test('category creation is available from the category menu', async ({ page }) => {
  let created: unknown;
  await mockFocus(page);
  await page.route('**/api/user/categories', (route) => {
    created = route.request().postDataJSON();
    return route.fulfill({ json: { user: { ...user, categories: [...user.categories, 'Writing'] } } });
  });
  await page.goto('/focus');
  const start = page.getByRole('button', { name: /start/i });
  const category = page.getByRole('combobox', { name: 'Category' });
  const name = page.getByLabel('New category');
  await expect(name).toBeHidden();
  await category.click();
  await page.getByRole('option', { name: 'Reading', exact: true }).click();
  await category.click();
  await page.getByRole('option', { name: '+ Add a category' }).click();
  await expect(name).toBeVisible();
  await expect(name).toBeFocused();
  await expect(start).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel adding category' }).click();
  await expect(name).toHaveCount(0);
  await expect(category).toBeFocused();
  await expect(category).toContainText('Reading');
  await category.click();
  await page.getByRole('option', { name: '+ Add a category' }).click();
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Enter a category name');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-describedby', 'focus-category-error');
  await name.fill('Writing');
  await name.press('Enter');
  await expect.poll(() => created).toEqual({ categoryName: 'Writing' });
  await expect(page.getByRole('combobox', { name: 'Category' })).toContainText('Writing');
  await expect(page.getByText('Enter a task name.')).toBeHidden();
  await page.getByLabel('Task name').fill('Write');
  await start.click();
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeFocused();
  await expect(category).toBeDisabled();
  await pause.click();
  await expect(start).toBeFocused();
});

test('today’s sessions show only the two most recent and link to history', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: {
      sessions: [
        { id: 'one', taskName: 'Write notes', category: 'Coding', durationMinutes: 25, completedAt: '2026-03-08T12:00:00Z' },
        { id: 'two', taskName: 'Read book', category: 'Reading', durationMinutes: 30, completedAt: '2026-03-08T11:00:00Z' },
        { id: 'three', taskName: 'Older task', category: 'Coding', durationMinutes: 20, completedAt: '2026-03-08T10:00:00Z' },
      ],
      total: 3, totalMinutes: 75, page: 1, limit: 8, categories: [],
    },
  }));
  await page.goto('/focus');
  const today = page.getByRole('complementary', { name: 'Today’s sessions' });
  await expect(today.getByText('3 completed')).toBeVisible();
  await expect(today.getByText('3 completed')).toHaveCSS('border-radius', '999px');
  await expect(today.getByText('75', { exact: true })).toBeVisible();
  await expect(today.getByText('Write notes')).toBeVisible();
  await expect(today.getByText('Read book')).toBeVisible();
  await expect(today.getByText('Older task')).toHaveCount(0);
  await expect(today.locator('li')).toHaveCount(2);
  await expect(today.locator('details')).toHaveCount(0);
  await expect(today.getByRole('link', { name: /view session history/i })).toBeVisible();
  await expect(today.getByText('Coding · 25 min')).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = today.locator('li');
    const first = rows.nth(0);
    const second = rows.nth(1);
    const [number, title, time, secondTitle, link, heading] = await Promise.all([
      first.locator('.today-number').boundingBox(),
      first.locator('strong').boundingBox(),
      first.locator('time').boundingBox(),
      second.locator('strong').boundingBox(),
      today.getByRole('link', { name: /view session history/i }).boundingBox(),
      today.getByRole('heading', { name: 'Today’s sessions' }).boundingBox(),
    ]);
    expect(title!.x).toBeCloseTo(secondTitle!.x, 0);
    expect(number!.y).toBeCloseTo(time!.y, 0);
    expect(link!.x).toBeCloseTo(heading!.x, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const timer = (await page.getByRole('region', { name: 'Focus timer' }).boundingBox())!;
  const todayBox = (await today.boundingBox())!;
  expect(timer.y + timer.height).toBeCloseTo(todayBox.y + todayBox.height, 0);
  const ring = (await page.locator('.timer-circle').boundingBox())!;
  const form = (await page.locator('.timer-panel form').boundingBox())!;
  expect(ring.width).toBeGreaterThan(13 * 16);
  expect(ring.width).toBeCloseTo(ring.height, 0);
  expect(form.y + form.height).toBeGreaterThan(timer.y + timer.height * 0.7);
  expect(form.y + form.height).toBeLessThanOrEqual(timer.y + timer.height);
});

test('audio section labels use the accent heading style', async ({ page }) => {
  await mockFocus(page);
  await page.goto('/focus');
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    for (const label of ['LO-FI RADIO', 'PLAY AUDIO']) {
      const element = page.getByText(label, { exact: true });
      await expect(element).toHaveCSS('font-weight', '700');
      expect(await element.evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--color-accent)';
        document.body.appendChild(probe);
        const matches = getComputedStyle(el).color === getComputedStyle(probe).color;
        probe.remove();
        return matches;
      })).toBe(true);
    }
  }
});

test('volume slider shows its current level and remains keyboard accessible', async ({ page }) => {
  await mockFocus(page);
  await useDesktopPlatform(page);
  await page.goto('/focus');
  const slider = page.getByRole('slider', { name: 'Volume' });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await slider.fill('35');
    await expect(slider).toHaveAttribute('style', /--volume-progress:\s*35%/);
    await expect(page.locator('.audio-volume > span')).toHaveText('35%');
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveValue('36');
    await expect(slider).toHaveAttribute('style', /--volume-progress:\s*36%/);
    expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

for (const [platform, userAgent, navigatorPlatform, touchPoints] of [
  ['iPhone', 'Mozilla/5.0 (iPhone) Safari/605.1', 'iPhone', 5],
  ['iPad', 'Mozilla/5.0 (iPad) Safari/605.1', 'iPad', 5],
  ['iPad desktop mode', 'Mozilla/5.0 (Macintosh) Safari/605.1', 'MacIntel', 5],
  ['Android', 'Mozilla/5.0 (Linux; Android 14) Chrome/120', 'Linux arm', 5],
] as const) {
  for (const guest of [false, true]) {
    test(`${platform} ${guest ? 'guest' : 'account'} volume guidance matches device controls`, async ({ page }) => {
      await page.addInitScript(({ userAgent, navigatorPlatform, touchPoints }) => {
        Object.defineProperty(navigator, 'userAgent', { value: userAgent });
        Object.defineProperty(navigator, 'platform', { value: navigatorPlatform });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: touchPoints });
      }, { userAgent, navigatorPlatform, touchPoints });
      if (!guest) await mockFocus(page);
      await page.goto(guest ? '/guest' : '/focus');
      const guidance = page.getByText('Use your device’s volume buttons to adjust the music.');
      const slider = page.getByRole('slider', { name: 'Volume' });
      if (platform === 'Android') {
        await expect(slider).toBeVisible();
        await expect(guidance).toHaveCount(0);
      } else {
        await expect(guidance).toBeVisible();
        await expect(slider).toHaveCount(0);
        await expect(page.locator('.audio-volume')).not.toContainText('%');
      }
      await page.setViewportSize({ width: 320, height: 812 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }
}

test('focus setup precedes today’s sessions and fits alongside the timer on wide screens', async ({ page }) => {
  await mockFocus(page);
  await useDesktopPlatform(page);
  await page.goto('/focus');
  for (const width of [320, 768, 1000, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const timer = (await page.getByRole('region', { name: 'Focus timer' }).boundingBox())!;
    const setup = (await page.getByRole('region', { name: 'Your focus setup' }).boundingBox())!;
    await expect(page.getByRole('region', { name: 'Lo-fi radio' })).toBeVisible();
    const task = (await page.getByLabel('Task name').boundingBox())!;
    const category = (await page.getByRole('combobox', { name: 'Category' }).boundingBox())!;
    if (width > 719) expect(category.y).toBeCloseTo(task.y, 0);
    const today = (await page.getByRole('complementary', { name: 'Today’s sessions' }).boundingBox())!;
    if (width > 999) {
      expect(setup.x).toBeGreaterThanOrEqual(timer.x + timer.width);
      expect(setup.y).toBeCloseTo(timer.y, 0);
    } else {
      expect(setup.y).toBeGreaterThanOrEqual(timer.y + timer.height);
    }
    await expect(page.getByRole('region', { name: 'Your focus setup' }).locator('.focus-panel')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Timer completion alerts' })).toHaveCount(0);
    expect(today.x).toBeCloseTo(setup.x, 0);
    expect(today.x + today.width).toBeCloseTo(setup.x + setup.width, 0);
    expect(today.y).toBeGreaterThanOrEqual(setup.y + setup.height);
    const volumeLabel = (await page.locator('label[for="focus-volume"]').boundingBox())!;
    const volumeSlider = (await page.getByLabel('Volume').boundingBox())!;
    expect(volumeLabel.y + volumeLabel.height / 2).toBeCloseTo(volumeSlider.y + volumeSlider.height / 2, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

test('iPhone audio uses device volume and continues across navigation', async ({ page }) => {
  await captureFocusAudio(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Safari/605.1' });
  });
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Music through navigation');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  const player = () => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { paused: audio.paused, volume: audio.volume };
  });
  await expect.poll(player).toEqual({ paused: false, volume: 1 });
  await page.getByRole('link', { name: /view session history/i }).click();
  await expect.poll(player).toEqual({ paused: false, volume: 1 });
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.getByText('Use your device’s volume buttons to adjust the music.')).toBeVisible();
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await expect.poll(player).toEqual({ paused: true, volume: 1 });
});

test('audio follows the selected timer mode and can be muted', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) =>
    route.fulfill({
      json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
    }),
  );
  await mockEmptySessions(page);
  await page.goto('/focus');
  await expect(page.getByRole('button', { name: 'Start', exact: true }).locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Play audio' }).locator('svg[aria-hidden="true"] path')).toHaveAttribute('d', 'M7 3v18l14-9z');
  await page.getByLabel('Task name').fill('Listen and focus');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause audio' }).locator('svg[aria-hidden="true"] path')).toHaveAttribute('d', 'M6 4h4v16H6zM14 4h4v16h-4z');
  await page.getByRole('button', { name: 'During Breaks' }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Switch timer' }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Muted', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('media timeline follows focus progress without seeking the timer or audio', async ({ page }) => {
  await page.clock.install();
  await captureFocusAudio(page);
  await page.addInitScript(() => {
    const state = window as Window & {
      mediaPosition?: MediaPositionState;
      mediaActions?: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>;
    };
    state.mediaActions = {};
    navigator.mediaSession.setPositionState = (position) => { state.mediaPosition = position; };
    navigator.mediaSession.setActionHandler = (action, handler) => { state.mediaActions![action] = handler; };
  });
  await page.route('**/api/users/me', (route) =>
    route.fulfill({ json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } } }),
  );
  await mockSuccessfulSessionSave(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Focus progress');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition?.duration,
  )).toBe(60);
  await page.clock.fastForward('00:10');
  const seek = await page.evaluate(() => {
    const state = window as Window & {
      focusAudio?: HTMLAudioElement;
      mediaActions?: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>;
      mediaPosition?: MediaPositionState;
    };
    const before = state.focusAudio!.currentTime;
    state.mediaActions!.seekto!({ action: 'seekto', seekTime: 45 });
    return { before, after: state.focusAudio!.currentTime, position: state.mediaPosition };
  });
  expect(seek.after).toBe(seek.before);
  expect(seek.position?.position).toBeCloseTo(10, 0);
  await expect(page).toHaveTitle('00:50 · Focus | VelvetFocus');
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition,
  )).toBeUndefined();
  await page.clock.fastForward('00:05');
  await page.getByRole('button', { name: 'Play audio' }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition?.position,
  )).toBeCloseTo(15, 0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition,
  )).toBeUndefined();
  expect(await page.evaluate(() =>
    (window as Window & { mediaActions?: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>> })
      .mediaActions?.seekto,
  )).toBeNull();
  const pausedPosition = await page.evaluate(() => {
    const saved = sessionStorage.getItem('velvetfocus.timer.focus-user');
    if (!saved) throw new Error('Saved focus timer not found.');
    return 60 - JSON.parse(saved).remainingMs / 1000;
  });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition?.position,
  )).toBeCloseTo(pausedPosition, 0);
  await page.clock.fastForward('00:51');
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition,
  )).toBeUndefined();
});

test('random preference selects a track for each new focus session but not resumes', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    Math.random = () => 0;
  });
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'mute', selectedTrack: 'random' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  const selector = page.getByRole('combobox', { name: 'Lo-fi radio' });
  await page.getByLabel('Task name').fill('Random music');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(selector).toContainText('2 AM Debug Loop');
  await page.clock.fastForward(1000);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(selector).toContainText('2 AM Debug Loop');
  await page.clock.fastForward(1000);
  await page.reload();
  await expect(selector).toContainText('2 AM Debug Loop');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Switch timer' }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(selector).toContainText('2 AM Debug Loop');
  await page.clock.fastForward(1000);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Focus', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Switch timer' }).click();
  await selector.click();
  await page.getByRole('option', { name: 'Warm Constellations' }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(selector).toContainText('Warm Constellations');
  await page.clock.fastForward(1000);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset timer' }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(selector).toContainText('2 AM Debug Loop');
});

test('selected music plays and switches without restarting the timer', async ({ page }) => {
  await captureFocusAudio(page);
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus', selectedTrack: 'moonlit-moss' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  const selector = page.getByRole('combobox', { name: 'Lo-fi radio' });
  await expect(selector).toContainText('Moonlit Moss');
  await page.getByLabel('Task name').fill('Listen to music');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { path: new URL(audio.src).pathname, playing: !audio.paused, duration: audio.duration };
  })).toMatchObject({ path: '/audio/moonlit-moss.mp3', playing: true, duration: expect.any(Number) });
  await selector.click();
  await expect(page.getByRole('option')).toHaveCount(20);
  await page.getByRole('option', { name: 'Chapter By Lamplight' }).click();
  await expect(selector).toContainText('Chapter By Lamplight');
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { path: new URL(audio.src).pathname, playing: !audio.paused, loop: audio.loop };
  })).toEqual({ path: '/audio/chapter-by-lamplight.mp3', playing: true, loop: true });
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await selector.click();
  await page.getByRole('option', { name: 'Rain Off the Neon Signs' }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Play audio' }).click();
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { path: new URL(audio.src).pathname, playing: !audio.paused };
  })).toEqual({ path: '/audio/rain-off-the-neon-signs.mp3', playing: true });
});

test('preferences preview pauses and resumes focus music without changing its track', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement) {
        const state = window as Window & { audioPlayers?: HTMLAudioElement[] };
        state.audioPlayers ??= [];
        if (!state.audioPlayers.includes(this)) state.audioPlayers.push(this);
      }
      return play.call(this);
    };
  });
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Focus with a preview');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  const select = page.getByRole('combobox', { name: 'Default track' });
  await select.click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  const players = () => page.evaluate(() =>
    ((window as Window & { audioPlayers?: HTMLAudioElement[] }).audioPlayers ?? [])
      .map((audio) => ({ path: new URL(audio.src).pathname, paused: audio.paused })),
  );
  await page.getByRole('button', { name: 'Preview track' }).click();
  await expect(page.getByRole('button', { name: 'Stop preview' })).toBeVisible();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: true },
    { path: '/audio/moonlit-moss.mp3', paused: false },
  ]);
  await page.getByRole('button', { name: 'Stop preview' }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: false },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await page.getByRole('button', { name: 'Preview track' }).click();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: false },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await select.click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  await page.getByRole('button', { name: 'Preview track' }).click();
  await select.click();
  await page.getByRole('option', { name: 'Almost Floating' }).click();
  await expect(page.getByRole('button', { name: 'Preview track' })).toBeVisible();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: false },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await select.click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  await page.getByRole('button', { name: 'Preview track' }).click();
  await page.getByRole('complementary', { name: 'Current timer' }).getByRole('button', { name: 'Pause', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Stop preview' }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: true },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await page.getByRole('button', { name: 'Preview track' }).click();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: true },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await expect(page.getByRole('combobox', { name: 'Lo-fi radio' })).toContainText('Chapter By Lamplight');
});

test('preferences reports preview playback failures', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    HTMLMediaElement.prototype.play = () => Promise.reject(new Error('blocked'));
  });
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.goto('/preferences');
  await page.getByRole('button', { name: 'Preview track' }).click();
  await expect(page.getByRole('alert')).toContainText('We couldn’t start the track preview. Try again.');
  await expect(page.getByRole('button', { name: 'Preview track' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Default track' }).click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('selected audio loops without stopping a running focus timer', async ({ page }) => {
  await captureFocusAudio(page);
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Listen to the loop');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio?.duration ?? 0,
  )).toBeGreaterThan(0);
  await page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    if (!audio) throw new Error('Focus audio player not found.');
    audio.currentTime = audio.duration - 0.25;
  });
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return !!audio && !audio.paused && audio.currentTime < 2;
  })).toBe(true);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('audio continues across navigation and follows the floating timer and sign out', async ({ page }) => {
  await page.clock.install();
  await captureFocusAudio(page);
  await useDesktopPlatform(page);
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.route('**/api/analytics/summary**', (route) => route.fulfill({
    json: { totalMinutes: 0, sessionCount: 0, daily: [], categories: [], streak: 0, streakAsOf: '2026-03-08' },
  }));
  const player = () => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { paused: audio.paused, volume: audio.volume };
  });
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Music through navigation');
  await page.getByLabel('Volume').fill('35');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(player).toEqual({ paused: false, volume: 0.35 });
  await page.getByRole('link', { name: /view session history/i }).click();
  await expect.poll(player).toEqual({ paused: false, volume: 0.35 });
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await timer.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(player).toEqual({ paused: true, volume: 0.35 });
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await timer.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(player).toEqual({ paused: false, volume: 0.35 });
  await timer.getByRole('link', { name: 'Open focus timer' }).click();
  await expect(page.getByLabel('Volume')).toHaveValue('35');
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await page.getByRole('link', { name: /view session history/i }).click();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeVisible();
  await expect.poll(player).toEqual({ paused: true, volume: 0.35 });
  await page.getByRole('button', { name: 'Play audio' }).click();
  await expect.poll(player).toEqual({ paused: false, volume: 0.35 });
  await page.clock.fastForward('01:01');
  await expect.poll(player).toEqual({ paused: true, volume: 0.35 });
  await page.getByRole('button', { name: 'Play audio' }).click();
  await expect.poll(player).toEqual({ paused: false, volume: 0.35 });
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect.poll(player).toEqual({ paused: true, volume: 0.65 });
});

test('audio playback failures can be retried from the floating timer', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!(window as Window & { allowAudio?: boolean }).allowAudio) {
        return Promise.reject(new Error('blocked'));
      }
      return play.call(this);
    };
  });
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Blocked audio');
  await page.getByRole('button', { name: /start/i }).click();
  const alert = page.getByRole('region', { name: 'Lo-fi radio' }).getByRole('alert');
  await expect(alert).toContainText('Audio didn’t start.');
  await expect(alert).toHaveCSS('font-weight', '600');
  await expect(alert).toHaveCSS('border-top-style', 'solid');
  await expectAccessibleInBothThemes(page);
  await page.getByRole('link', { name: /view session history/i }).click();
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await expect(timer.getByRole('alert')).toContainText('Audio didn’t start.');
  const retry = timer.getByRole('button', { name: 'Retry audio' });
  await expect(retry).toBeVisible();
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const notice = timer.locator('.timer-float__notice--audio');
    const [noticeBox, retryBox] = await Promise.all([notice.boundingBox(), retry.boundingBox()]);
    expect(noticeBox!.height).toBeLessThanOrEqual(48);
    expect(retryBox!.height).toBeGreaterThanOrEqual(44);
    expect(retryBox!.x + retryBox!.width).toBeLessThanOrEqual(width);
    await expect.poll(async () => {
      const height = await timer.evaluate((element) => {
        if (!(element instanceof HTMLElement)) throw new Error('Timer is not an HTML element.');
        return element.offsetHeight;
      });
      const padding = await page.locator('main').evaluate((element) => parseFloat(getComputedStyle(element).paddingBottom));
      return Math.abs(padding - height - 16);
    }).toBeLessThan(1);
  }
  await retry.click();
  await expect(timer.getByRole('alert')).toContainText('Audio didn’t start.');
  await expect(retry).toBeFocused();
  await page.setViewportSize({ width: 320, height: 812 });
  const timerBox = (await timer.boundingBox())!;
  expect(timerBox.x).toBeGreaterThanOrEqual(0);
  expect(timerBox.x + timerBox.width).toBeLessThanOrEqual(320);
  await expectAccessibleInBothThemes(page);
  await page.evaluate(() => { (window as Window & { allowAudio?: boolean }).allowAudio = true; });
  await retry.click();
  await expect(timer.getByRole('alert')).toHaveCount(0);
  await expect(timer.getByRole('button', { name: 'Pause', exact: true }).filter({ visible: true })).toBeFocused();
  await expect(page).toHaveURL(/\/history$/);
  await timer.getByRole('link', { name: 'Open focus timer' }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
});

test('timer confirmations support cancellation, keyboard focus, and both themes', async ({ page }) => {
  await page.clock.install();
  await mockFocus(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Review');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:10');
  const reset = page.getByRole('button', { name: 'Reset', exact: true });
  await reset.click();
  const dialog = page.getByRole('alertdialog', { name: 'Reset this timer?' });
  await expect(dialog).toContainText('Your current progress will be lost.');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Reset timer' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectAccessibleInBothThemes(page);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(reset).toBeFocused();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await reset.click();
  await dialog.getByRole('button', { name: 'Reset timer' }).click();
  await expect(page.getByText('01:00')).toBeVisible();
  await expect(page.getByRole('button', { name: /start/i })).toBeVisible();
});

test('a timer completing while its confirmation is open is not reset or skipped', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await mockSuccessfulSessionSave(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Finish while confirming');
  await page.getByRole('button', { name: /start/i }).click();
  await page.getByRole('button', { name: /skip/i }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Skip this timer?' });
  await expect(dialog).toBeVisible();
  await page.clock.fastForward('01:01');
  await dialog.getByRole('button', { name: 'Skip timer' }).click();
  await expect(page.getByText('02:00')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Session saved' })).toBeVisible();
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
  const skipToBreak = page.getByRole('button', { name: /skip to break/i });
  await expect(skipToBreak).toHaveAccessibleDescription('Skip to the short break without saving this focus session. The next timer won’t start automatically.');
  await page.getByLabel('Task name').fill('Navigation test');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: /view session history/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.getByText('00:40')).toBeVisible();
  await skipToBreak.click();
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toContainText('this focus session won’t be saved');
  await confirmation.getByRole('button', { name: 'Skip timer' }).click();
  await expect(page.getByText('02:00')).toBeVisible();
  await expect(page.getByRole('button', { name: /start/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /skip to focus/i }))
    .toHaveAccessibleDescription('Skip this break and move to focus. The next timer won’t start automatically.');
  expect(posts).toBe(0);
});
