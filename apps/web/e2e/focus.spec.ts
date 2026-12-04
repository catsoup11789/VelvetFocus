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

test('browser title follows the active timer across navigation, pauses, and breaks', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { session: {} } })
    : route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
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
  await expect(page.getByRole('button', { name: 'Clear task' })).toBeDisabled();
  await page.getByLabel('Task name').fill('Test');
  await page.getByLabel('Task name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Clear task' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('clear task keeps the category and timer progress while removing the saved task', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  const task = page.getByLabel('Task name');
  const category = page.getByRole('combobox', { name: 'Category' });
  const clear = page.getByRole('button', { name: 'Clear task' });
  await task.fill('Write');
  await category.click();
  await page.getByRole('option', { name: 'Reading', exact: true }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(clear).toBeDisabled();
  await page.clock.fastForward('00:10');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await clear.click();
  await expect(task).toBeEmpty();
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

test('timer reset feedback is prominent beside the controls', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    const status = page.getByRole('status').filter({ hasText: 'Timer reset.' });
    await expect(status).toBeVisible();
    await expect(status).toHaveCSS('font-weight', '600');
    const statusBox = (await status.boundingBox())!;
    const actions = (await page.locator('.timer-actions').boundingBox())!;
    expect(statusBox.y).toBeGreaterThanOrEqual(actions.y + actions.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

test('timer ring tracks elapsed progress, pause, reset, and timer changes', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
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
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  const cycle = page.locator('.timer-cycle');
  await expect(cycle).toContainText('Focus session 1 of 4');
  await expect(cycle).toContainText('Short break next');
  await expect(cycle).toContainText('A longer break follows every 4 completed focus sessions.');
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
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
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
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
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
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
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

test('focus setup precedes today’s sessions and fits alongside the timer on wide screens', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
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
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Switch timer' }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Muted', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('sample audio loops without stopping a running focus timer', async ({ page }) => {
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
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Listen to the loop');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio?.duration ?? 0,
  )).toBeGreaterThan(0);
  await page.evaluate(() => {
    const audio = (window as Window & { focusAudio: HTMLAudioElement }).focusAudio;
    audio.currentTime = audio.duration - 0.25;
  });
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio: HTMLAudioElement }).focusAudio;
    return !audio.paused && audio.currentTime < 2;
  })).toBe(true);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('audio continues across navigation and follows the floating timer and sign out', async ({ page }) => {
  await page.clock.install();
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
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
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
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Blocked audio');
  await page.getByRole('button', { name: /start/i }).click();
  const alert = page.getByRole('region', { name: 'Lo-fi radio' }).getByRole('alert');
  await expect(alert).toContainText('Audio could not start');
  await expect(alert).toHaveCSS('font-weight', '600');
  await expect(alert).toHaveCSS('border-top-style', 'solid');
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
  await page.getByRole('link', { name: /view session history/i }).click();
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await expect(timer.getByRole('alert')).toContainText('Audio could not start');
  const retry = timer.getByRole('button', { name: 'Retry audio' });
  await expect(retry).toBeVisible();
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const notice = timer.locator('.timer-float__notice--audio');
    const [noticeBox, retryBox] = await Promise.all([notice.boundingBox(), retry.boundingBox()]);
    expect(noticeBox!.height).toBeLessThanOrEqual(48);
    expect(retryBox!.height).toBeGreaterThanOrEqual(44);
    expect(retryBox!.x + retryBox!.width).toBeLessThanOrEqual(width);
  }
  await retry.click();
  await expect(timer.getByRole('alert')).toContainText('Audio could not start');
  await expect(retry).toBeFocused();
  await page.setViewportSize({ width: 320, height: 812 });
  const timerBox = (await timer.boundingBox())!;
  expect(timerBox.x).toBeGreaterThanOrEqual(0);
  expect(timerBox.x + timerBox.width).toBeLessThanOrEqual(320);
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
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Review');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:10');
  const reset = page.getByRole('button', { name: 'Reset', exact: true });
  await reset.click();
  const dialog = page.getByRole('alertdialog', { name: 'Reset this timer?' });
  await expect(dialog).toContainText('Current progress will be lost.');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Reset timer' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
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
  await page.route('**/api/sessions**', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { session: {} } })
    : route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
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
