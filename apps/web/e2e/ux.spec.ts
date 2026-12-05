import { expect, test } from '@playwright/test';
import axe from 'axe-core';
import { openHistoryFilters } from './history-filters';

const user = {
  id: 'ux-user', username: 'River', email: 'river@example.test',
  categories: ['Coding'],
  preferences: { focusMinutes: 1, shortBreakMinutes: 5, longBreakMinutes: 15, selectedTrack: 'chapter-by-lamplight', audioMode: 'mute' },
};

async function setup(page: import('@playwright/test').Page) {
  await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { session: {} } })
    : route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
  await page.route('**/api/analytics/summary**', (route) => route.fulfill({ json: { totalMinutes: 0, sessionCount: 0, daily: [], categories: [], streak: 0, streakAsOf: '2026-03-08' } }));
}

test('required labels use consistent pills without changing accessible field names', async ({ page }) => {
  await setup(page);
  for (const path of ['/auth/login', '/auth/signup']) {
    await page.goto(path);
    await expect(page.getByLabel('Email address')).toHaveAttribute('required', '');
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('required', '');
    await expect(page.locator('.auth-form .vf-required')).toHaveCount(0);
  }
  await page.goto('/focus');
  await expect(page.getByLabel('Task name')).toHaveAttribute('required', '');
  await expect(page.locator('label[for="focus-task"] .vf-required')).toBeVisible();
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await expect(page.getByLabel('Task name')).not.toHaveAttribute('required', '');
  await expect(page.locator('label[for="focus-task"] .vf-required')).toHaveCount(0);
  await page.goto('/preferences');
  await expect(page.getByLabel('Focus Minutes (required)')).toHaveAttribute('required', '');
  const badge = page.locator('label[for="profile-focus-minutes"] .vf-required');
  await expect(badge).toHaveText('Required');
  await expect(badge).toHaveCSS('border-radius', '999px');
  await page.goto('/history');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expect(page.getByLabel('Task name (required)')).toHaveAttribute('required', '');
  await expect(page.getByRole('combobox', { name: 'Category (required)' })).toHaveAttribute('aria-required', 'true');
  await expect(page.locator('label[for="history-session-category"] .vf-required')).toHaveText('Required');
  await expect(page.getByLabel('Notes')).toBeVisible();
});

test('category pills stay compact with centered touch-friendly remove controls', async ({ page }) => {
  await setup(page);
  await page.goto('/preferences');
  const chip = page.locator('.profile-category-chip').first();
  const remove = chip.getByRole('button');
  const label = chip.locator(':scope > span');
  const chipBox = (await chip.boundingBox())!;
  const removeBox = (await remove.boundingBox())!;
  const labelBox = (await label.boundingBox())!;
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  expect(chipBox.height).toBeCloseTo(touch ? 44 : 32, 0);
  expect(removeBox.height).toBeGreaterThanOrEqual(touch ? 44 : 24);
  expect(removeBox.y + removeBox.height / 2).toBeCloseTo(chipBox.y + chipBox.height / 2, 0);
  expect(labelBox.y + labelBox.height / 2).toBeCloseTo(chipBox.y + chipBox.height / 2, 0);
  await expect(remove).toHaveCSS('padding', '0px');
});

test('segmented controls use subtle hover fills and visible keyboard focus', async ({ page }) => {
  await setup(page);
  await page.goto('/focus');
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    for (const name of ['Timer mode', 'Audio playback mode']) {
      const buttons = page.getByRole('group', { name }).getByRole('button');
      for (let index = 0; index < await buttons.count(); index++) {
        const button = buttons.nth(index);
        if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
          await button.hover();
          if (await button.getAttribute('aria-pressed') === 'false') {
            await expect(button).toHaveCSS('box-shadow', 'none');
            await expect(button).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
          }
        }
        await page.keyboard.press('Tab');
        await button.focus();
        await expect(button).toHaveCSS('outline-style', 'solid');
        await expect(button).toHaveCSS('outline-offset', '-3px');
      }
    }
  }
  await page.emulateMedia({ forcedColors: 'active' });
  const button = page.getByRole('group', { name: 'Timer mode' }).getByRole('button').nth(1);
  await page.keyboard.press('Tab');
  await button.focus();
  await expect(button).toHaveCSS('outline-style', 'solid');
  await expect(button).toHaveCSS('outline-offset', '-3px');
});

test('form fields share polished styling and keep visible focus and invalid states', async ({ page }) => {
  await setup(page);
  for (const [path, selector] of [
    ['/auth/login', '#auth-email'],
    ['/focus', '#focus-task'],
    ['/history', '#history-category-filter'],
    ['/stats', '#stats-range'],
    ['/preferences', '#profile-focus-minutes'],
  ]) {
    await page.goto(path);
    if (path === '/history') await openHistoryFilters(page);
    const field = page.locator(selector);
    await expect(field).toBeVisible();
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
      await expect(field).toHaveCSS('border-radius', '10.4px');
      const background = await field.evaluate((element) => getComputedStyle(element).backgroundImage);
      if (theme === 'dark') expect(background).toBe('none');
      else expect(background).toContain('gradient');
      await page.keyboard.press('Tab');
      await field.focus();
      expect(await field.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
    }
  }
  await page.goto('/history');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  const task = page.getByLabel('Task name (required)');
  const normalBorder = await task.evaluate((element) => getComputedStyle(element).borderColor);
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(task).toHaveAttribute('aria-invalid', 'true');
  await expect.poll(() => task.evaluate((element) => getComputedStyle(element).borderColor)).not.toBe(normalBorder);
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(task).toHaveCSS('background-image', 'none');
  await expect(task).toHaveCSS('box-shadow', 'none');
});

test('validation messages do not stretch or misalign neighboring controls', async ({ page }) => {
  await setup(page);
  await page.goto('/preferences');
  const tag = page.getByLabel('New tag');
  const addTag = page.getByRole('button', { name: 'Add Tag' });
  const tagBefore = (await tag.boundingBox())!;
  const buttonBefore = (await addTag.boundingBox())!;
  await addTag.click();
  await expect(page.getByText('Enter a category name.')).toBeVisible();
  const tagAfter = (await tag.boundingBox())!;
  const buttonAfter = (await addTag.boundingBox())!;
  expect(tagAfter.height).toBeCloseTo(tagBefore.height, 0);
  if (buttonBefore.x > tagBefore.x + tagBefore.width) {
    expect(buttonAfter.y).toBeCloseTo(tagAfter.y, 0);
  } else {
    const error = (await page.getByText('Enter a category name.').boundingBox())!;
    expect(buttonAfter.y).toBeGreaterThanOrEqual(error.y + error.height);
  }
  const shortBreak = page.getByLabel('Short Break Minutes (required)');
  const focusMinutes = page.getByLabel('Focus Minutes (required)');
  const breakBefore = (await shortBreak.boundingBox())!;
  const focusBefore = (await focusMinutes.boundingBox())!;
  await focusMinutes.fill('');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.locator('#profile-focus-error')).toBeVisible();
  const breakAfter = (await shortBreak.boundingBox())!;
  expect(breakAfter.height).toBeCloseTo(breakBefore.height, 0);
  if (breakBefore.x > focusBefore.x + focusBefore.width) {
    const focusAfter = (await focusMinutes.boundingBox())!;
    expect(breakAfter.y - focusAfter.y).toBeCloseTo(breakBefore.y - focusBefore.y, 0);
  }

  await page.goto('/focus');
  const category = page.getByLabel('Category', { exact: true });
  const task = page.getByLabel('Task name');
  const categoryBefore = (await category.boundingBox())!;
  const taskBefore = (await task.boundingBox())!;
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByText('Enter a task name.')).toBeVisible();
  const categoryAfter = (await category.boundingBox())!;
  expect(categoryAfter.height).toBeCloseTo(categoryBefore.height, 0);
  if (categoryBefore.x > taskBefore.x + taskBefore.width) {
    const taskAfter = (await task.boundingBox())!;
    expect(categoryAfter.y - taskAfter.y).toBeCloseTo(categoryBefore.y - taskBefore.y, 0);
  }
});

test('styled dropdowns support keyboard selection and Escape inside the session dialog', async ({ page }) => {
  await setup(page);
  await page.goto('/history');
  await openHistoryFilters(page);
  const filter = page.getByRole('combobox', { name: 'Date range' });
  await filter.focus();
  await page.keyboard.press('ArrowDown');
  await expect(filter).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(filter).toContainText('Choose dates');
  await expect(page.getByLabel('From date', { exact: true })).toBeVisible();
  await filter.click();
  await page.keyboard.press('Escape');
  await expect(filter).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  const dialog = page.getByRole('dialog');
  const category = page.getByRole('combobox', { name: 'Category (required)' });
  await category.click();
  await expect(dialog.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

test('dropdowns ignore stale scroll events but close on viewport changes', async ({ page }) => {
  await setup(page);
  await page.goto('/focus');
  await page.evaluate(() => { document.querySelector('main')!.style.minHeight = '3000px'; });
  const category = page.getByRole('combobox', { name: 'Category' });
  await category.click();
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => window.scrollBy(0, 100));
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await category.click();
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await expect(category).toHaveAttribute('aria-expanded', 'false');
});

test('session dates and times use the same local 12-hour format across pages', async ({ page }) => {
  await setup(page);
  const completedAt = await page.evaluate(() => new Date(2026, 11, 4, 15, 7).toISOString());
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: {
      sessions: [{ id: '1', taskName: 'Formatted session', category: 'Coding', durationMinutes: 25, notes: '', completedAt, isManual: true }],
      total: 1, totalMinutes: 25, page: 1, limit: 8, categories: ['Coding'],
    },
  }));
  await page.goto('/focus');
  await expect(page.getByRole('complementary', { name: 'Today’s sessions' }).locator('time')).toHaveText('3:07 PM');
  await page.goto('/history');
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const results = page.locator(width < 720 ? '.history-cards' : '.history-table');
    await expect(results).toContainText('Dec 4 · 3:07 PM');
  }
  await page.getByRole('button', { name: 'Edit Formatted session' }).filter({ visible: true }).click();
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('Dec 4, 2026');
  await expect(page.getByLabel('Time (AM/PM)')).toHaveValue('3:07 PM');
});

test('calendar supports keyboard selection, manual dates, and separate time validation', async ({ page }) => {
  await setup(page);
  let saved: { completedAt?: string } | undefined;
  await page.route('**/api/sessions**', async (route) => {
    if (route.request().method() === 'POST') {
      saved = route.request().postDataJSON() as { completedAt: string };
      await route.fulfill({ status: 201, json: { session: {} } });
    } else {
      await route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } });
    }
  });
  await page.goto('/history');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expect(page.getByLabel('Task name (required)')).toBeFocused();
  await page.getByLabel('Task name (required)').fill('Calendar test');
  const date = page.getByLabel('Date', { exact: true });
  const time = page.getByLabel('Time (AM/PM)');
  await date.fill('Feb 28, 2024');
  await time.fill('1:25 PM');
  await expect(date).toHaveValue('Feb 28, 2024');
  await page.getByRole('button', { name: 'Choose date from calendar' }).click();
  const calendar = page.getByRole('region', { name: 'Choose a date' });
  await expect(calendar).toBeVisible();
  await expect(calendar.locator('strong')).toContainText('2024');
  await expect(calendar.getByRole('button', { name: /February 28, 2024/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(calendar.getByRole('button', { name: /February 29, 2024/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(date).toHaveValue('Feb 29, 2024');
  await date.fill('Feb 29, 2023');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Enter a valid date and time, like Dec 4, 2026 and 1:25 PM.')).toBeVisible();
  await expect(date).toBeFocused();
  await date.fill('Feb 29, 2024');
  await time.fill('');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByText('Enter a valid date and time, like Dec 4, 2026 and 1:25 PM.')).toBeVisible();
  await expect(time).toBeFocused();
  await time.fill('1:25 PM');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect.poll(() => saved?.completedAt).toBe(await page.evaluate(() => new Date('2024-02-29T13:25').toISOString()));
});

test('manual time entry handles midnight, noon and invalid times', async ({ page }) => {
  await setup(page);
  const saved: string[] = [];
  await page.route('**/api/sessions**', async (route) => {
    if (route.request().method() === 'POST') {
      saved.push((route.request().postDataJSON() as { completedAt: string }).completedAt);
      await route.fulfill({ status: 201, json: { session: {} } });
    } else {
      await route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } });
    }
  });
  await page.goto('/history');
  for (const [timeValue, hour] of [['12:00 AM', 0], ['12:00 PM', 12]] as const) {
    await page.getByRole('button', { name: 'Add Manual Session' }).click();
    await page.getByLabel('Task name (required)').fill('Time entry');
    const date = page.getByLabel('Date', { exact: true });
    const time = page.getByLabel('Time (AM/PM)');
    await date.fill('2024-02-29');
    await time.fill('13:60 PM');
    await expect(date).toHaveValue('Feb 29, 2024');
    await page.getByRole('button', { name: 'Save session' }).click();
    await expect(time).toBeFocused();
    await expect(time).toHaveAttribute('aria-invalid', 'true');
    await time.fill(timeValue.toLowerCase());
    await page.getByRole('button', { name: 'Save session' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    expect(saved.at(-1)).toBe(await page.evaluate((value) => new Date(2024, 1, 29, value).toISOString(), hour));
  }
});

test('history date filters use styled calendars and preserve inclusive local date ranges', async ({ page }) => {
  await setup(page);
  const queries: string[] = [];
  await page.route('**/api/sessions**', (route) => {
    queries.push(route.request().url());
    return route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } });
  });
  await page.goto('/history');
  await openHistoryFilters(page);
  await page.getByRole('combobox', { name: 'Date range' }).click();
  await page.getByRole('option', { name: 'Choose dates' }).click();
  const from = page.getByLabel('From date', { exact: true });
  const to = page.getByLabel('To date', { exact: true });
  await from.fill('Mar 9, 2024');
  await to.fill('Mar 10, 2024');
  const expected = await page.evaluate(() => ({
    from: new Date(2024, 2, 9).toISOString(),
    to: new Date(2024, 2, 11).toISOString(),
  }));
  await expect.poll(() => {
    const url = new URL(queries.at(-1)!);
    return { from: url.searchParams.get('from'), to: url.searchParams.get('to') };
  }).toEqual(expected);
  await page.getByRole('button', { name: 'Choose from date from calendar' }).click();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose to date from calendar' }).click();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /March 10, 2024/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: /March 11, 2024/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(to).toHaveValue('Mar 11, 2024');
  await expect.poll(() => new URL(queries.at(-1)!).searchParams.get('to'))
    .toBe(await page.evaluate(() => new Date(2024, 2, 12).toISOString()));
  await to.fill('Feb 30, 2024');
  await expect(page.getByText('Enter a valid date, like Dec 4, 2026.')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Enter valid dates');
  await to.fill('Mar 8, 2024');
  await expect(page.getByRole('alert')).toContainText('The end date must be on or after the start date.');
  await to.fill('');
  await expect.poll(() => {
    const url = new URL(queries.at(-1)!);
    return { from: url.searchParams.get('from'), to: url.searchParams.get('to') };
  }).toEqual({ from: expected.from, to: null });
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByLabel('From date', { exact: true })).toHaveCount(0);
});

test('calendar and dropdown overlays do not move surrounding content', async ({ page }) => {
  await setup(page);
  await page.goto('/history');
  await openHistoryFilters(page);
  await expect(page.getByText('No sessions yet.')).toBeVisible();
  const heading = page.getByRole('heading', { name: 'Your focus, on record.' });
  const range = page.getByRole('combobox', { name: 'Date range' });
  const headingBefore = (await heading.boundingBox())!;
  await range.click();
  await expect(page.getByRole('listbox', { name: 'Date range' })).toBeVisible();
  expect((await heading.boundingBox())!.y).toBeCloseTo(headingBefore.y, 0);
  await page.getByRole('option', { name: 'Choose dates' }).click();
  const anchor = page.getByRole('button', { name: 'Choose from date from calendar' });
  const to = page.getByLabel('To date', { exact: true });
  await anchor.scrollIntoViewIfNeeded();
  const before = (await to.boundingBox())!;
  await anchor.click();
  const calendar = page.getByRole('region', { name: 'Choose a date' });
  await expect(calendar).toBeVisible();
  expect((await to.boundingBox())!.y).toBeCloseTo(before.y, 0);
  const box = (await calendar.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expect(page.getByLabel('Task name (required)')).toBeFocused();
  await page.getByLabel('Task name (required)').fill('Overlay test');
  const toggle = page.getByRole('button', { name: 'Choose date from calendar' });
  await toggle.scrollIntoViewIfNeeded();
  const notes = page.getByLabel('Notes');
  const notesBefore = (await notes.boundingBox())!;
  await toggle.click();
  await expect(calendar).toBeVisible();
  expect((await notes.boundingBox())!.y).toBeCloseTo(notesBefore.y, 0);
  const dialogBox = (await calendar.boundingBox())!;
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(viewport.height);
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
});

test('calendar closes when tabbing away and controls honor reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page);
  await page.goto('/history');
  await openHistoryFilters(page);
  const range = page.getByRole('combobox', { name: 'Date range' });
  await range.click();
  await expect(range.locator('svg')).toHaveCSS('transition-duration', '1e-05s');
  await expect(page.getByRole('listbox', { name: 'Date range' })).toHaveCSS('animation-duration', '1e-05s');
  await page.getByRole('option', { name: 'Choose dates' }).click();
  const toggle = page.getByRole('button', { name: 'Choose from date from calendar' });
  await toggle.click();
  const calendar = page.getByRole('region', { name: 'Choose a date' });
  await expect(calendar).toBeVisible();
  await expect(calendar).toHaveCSS('animation-duration', '1e-05s');
  await expect(calendar.locator('button[tabindex="0"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(calendar).not.toBeVisible();
});

test('timer and session editor motion reflects interaction and respects reduced motion', async ({ page }) => {
  await setup(page);
  await page.goto('/focus');
  const ring = page.locator('.timer-circle');
  await expect(ring).not.toHaveClass(/timer-circle--running/);
  await page.getByLabel('Task name').fill('Motion test');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(ring).toHaveClass(/timer-circle--running/);
  await page.getByRole('button', { name: /pause/i }).click();
  await expect(ring).not.toHaveClass(/timer-circle--running/);
  await page.getByRole('link', { name: /view session history/i }).click();
  const floating = page.getByRole('complementary', { name: 'Current timer' });
  await expect(floating).toHaveCSS('animation-name', /timer-arrive$/);
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('animation-name', /editor-open$/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(dialog).toHaveCSS('animation-duration', '1e-05s');
  await expect(floating).toHaveCSS('animation-duration', '1e-05s');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(ring).toHaveCSS('transition-duration', '1e-05s');
});

test('floating timer pauses and resumes across pages and protects active work', async ({ page }) => {
  await page.clock.install();
  await setup(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Writing');
  await page.getByRole('button', { name: /start/i }).click();
  expect(await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  })).toBe(true);
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: /view session history/i }).click();
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await expect(timer).toContainText('00:50');
  await timer.getByRole('button', { name: 'Pause' }).click();
  await expect(timer.getByRole('button', { name: 'Resume' })).toBeFocused();
  await page.clock.fastForward('00:10');
  await expect(timer).toContainText('00:50');
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  await expect(timer).toContainText('00:50');
  await timer.getByRole('button', { name: 'Resume' }).click();
  await expect(timer.getByRole('button', { name: 'Pause' })).toBeFocused();
  await page.clock.fastForward('00:10');
  await expect(timer).toContainText('00:40');
  await timer.getByRole('link', { name: 'Open focus timer' }).click();
  await expect(page.getByText('00:40')).toBeVisible();
});

test('floating timer starts a task in place and confirms resetting progress', async ({ page }) => {
  await page.clock.install();
  await setup(page);
  await page.goto('/history');
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await expect(timer.getByText('Time to focus')).toBeVisible();
  expect((await timer.boundingBox())!.width).toBeLessThanOrEqual(400);
  const mobile = page.viewportSize()!.width <= 719;
  for (const name of mobile ? ['Start', 'More timer controls'] : ['Start', 'Reset']) {
    expect((await timer.getByRole('button', { name, exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await timer.getByRole('button', { name: 'Start', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Start a focus session' });
  await expect(dialog.getByLabel('Task name')).toBeFocused();
  await page.addScriptTag({ content: axe.source });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    const violations = await page.evaluate(async () => {
      const result = await (window as Window & { axe: typeof axe }).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }));
    });
    expect(violations).toEqual([]);
  }
  await dialog.getByRole('button', { name: 'Start focus' }).click();
  await expect(dialog.getByText('Enter a task name.')).toBeVisible();
  await dialog.getByLabel('Task name').fill('Writing from history');
  await dialog.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Coding' }).click();
  await dialog.getByRole('button', { name: 'Start focus' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page).toHaveURL(/\/history/);
  await expect(timer).toContainText('Writing from history');
  await expect(timer.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await page.clock.fastForward('00:10');
  if (mobile) await timer.getByRole('button', { name: 'More timer controls' }).click();
  await timer.getByRole('button', { name: 'Reset' }).click();
  const confirmation = page.getByRole('alertdialog');
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(timer.getByRole('button', { name: 'Pause' })).toBeEnabled();
  await timer.getByRole('button', { name: 'Reset' }).click();
  await confirmation.getByRole('button', { name: 'Reset timer' }).click();
  await expect(timer).toContainText('01:00');
  await timer.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(dialog.getByLabel('Task name')).toHaveValue('Writing from history');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(timer.getByRole('button', { name: 'Start', exact: true })).toBeFocused();
  await timer.getByRole('link', { name: 'Open focus timer' }).click();
  await expect(page.getByLabel('Task name')).toHaveValue('Writing from history');
  await expect(page.getByRole('combobox', { name: 'Category' })).toContainText('Coding');
});

test('preferences is in navigation and sign out is in preferences at every size', async ({ page }) => {
  await setup(page);
  for (const width of [320, 768, 1399, 1400, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/focus');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const account = page.locator('.site-account');
    const preferences = page.getByRole('link', { name: 'Preferences', exact: true });
    await expect(nav.getByRole('link')).toHaveCount(width < 1400 ? 4 : 3);
    if (width < 1400) {
      await expect(account).toBeHidden();
      await expect(nav.getByRole('link', { name: 'Preferences', exact: true })).toBeVisible();
    } else {
      await expect(account.getByRole('link', { name: 'Preferences', exact: true })).toBeVisible();
    }
    await expect(page.locator('.site-header').getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await expect(preferences).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await preferences.click();
    await expect(preferences).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  }
});

test('main navigation stays mounted and aligned while changing pages', async ({ page }) => {
  await setup(page);
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/focus');
    const header = page.locator('.site-header');
    await header.evaluate((element) => element.setAttribute('data-persistent-test', 'present'));
    const links = header.getByRole('navigation', { name: 'Main navigation' }).getByRole('link');
    const initial = await links.evaluateAll((elements) => elements.map((element) => {
      const { x, width: itemWidth } = element.getBoundingClientRect();
      return { x, width: itemWidth };
    }));
    await page.evaluate(() => { document.querySelector('main')!.style.minHeight = '3000px'; });
    expect(await page.evaluate(() => document.documentElement.scrollHeight > document.documentElement.clientHeight)).toBe(true);
    for (const name of [/history/i, 'Stats', 'Focus']) {
      await header.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name }).click();
      await expect(header).toHaveAttribute('data-persistent-test', 'present');
      const current = await links.evaluateAll((elements) => elements.map((element) => {
        const { x, width: itemWidth } = element.getBoundingClientRect();
        return { x, width: itemWidth };
      }));
      expect(current).toEqual(initial);
      await expect(header.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    }
  }
});

test('navigation icons preserve labels and fit at narrow and wide sizes', async ({ page }) => {
  await setup(page);
  for (const width of [320, 390, 659, 660, 719, 720, 768, 1024, 1399, 1400]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/focus');
    const header = page.locator('.site-header');
    const links = header.getByRole('navigation', { name: 'Main navigation' }).getByRole('link');
    for (const link of await links.all()) {
      await expect(link.locator('svg[aria-hidden="true"]')).toBeVisible();
      expect(await link.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    const preferences = header.getByRole('link', { name: 'Preferences', exact: true });
    await expect(preferences.locator('svg[aria-hidden="true"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

test('mobile navigation stacks smaller labels below icons while tablet stays horizontal', async ({ page }) => {
  await setup(page);
  for (const width of [320, 390, 659, 660, 719, 720, 768]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/focus');
    const tabs = page.locator('.site-nav > a, .site-nav > button');
    for (const tab of await tabs.all()) {
      const icon = tab.locator('svg');
      const label = tab.locator('span:visible');
      await expect(label).toBeVisible();
      const iconBox = (await icon.boundingBox())!;
      const labelBox = (await label.boundingBox())!;
      if (width <= 719) {
        expect(labelBox.y).toBeGreaterThanOrEqual(iconBox.y + iconBox.height);
        const fontSize = await label.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
        expect(fontSize).toBeGreaterThanOrEqual(9);
        expect(fontSize).toBeLessThanOrEqual(12);
      } else {
        expect(labelBox.x).toBeGreaterThanOrEqual(iconBox.x + iconBox.width);
        await expect(label).toHaveCSS('font-size', '15.488px');
      }
      expect(await tab.evaluate((element) =>
        element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight)).toBe(true);
    }
  }
});

test('header remains visible and usable while scrolling', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/focus');
  await page.evaluate(() => { document.querySelector('main')!.style.minHeight = '3000px'; });
  await page.evaluate(() => window.scrollTo(0, 1000));
  const header = page.locator('.site-header');
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(0);
  await header.getByRole('link', { name: /history/i }).click();
  await expect(page.getByRole('heading', { name: 'Your focus, on record.' })).toBeVisible();
  await expect(header.getByRole('link', { name: /history/i })).toHaveAttribute('aria-current', 'page');
});

test('sticky header keeps branding and navigation inside the mobile safe area', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/focus', '/history', '/stats', '/preferences']) {
    await page.goto(path);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--safe-area-top', '47px');
      document.documentElement.style.setProperty('--safe-area-bottom', '34px');
      document.querySelector('main')!.style.minHeight = '3000px';
      window.scrollTo(0, 1000);
    });
    const header = page.locator('.site-header');
    await expect(header).toHaveClass(/site-header--compact/);
    await expect.poll(async () => (await header.boundingBox())!.y).toBe(47);
    const brand = (await header.locator('.site-brand__wordmark').boundingBox())!;
    const nav = (await header.locator('.site-nav').boundingBox())!;
    expect(brand.y).toBeGreaterThanOrEqual(47);
    expect(nav.y).toBeGreaterThanOrEqual(brand.y + brand.height);
    expect(nav.y + nav.height).toBeLessThan(812 - 34);
    for (const link of await header.locator('.site-nav > a').all()) {
      expect(await link.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      })).toBe(true);
    }
  }
});

test('guest sticky header stays inside the mobile safe area', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/guest');
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-area-top', '47px');
    document.querySelector('main')!.style.minHeight = '3000px';
    window.scrollTo(0, 1000);
  });
  const guestHeader = page.locator('.site-header');
  await expect(guestHeader).toHaveClass(/site-header--compact/);
  await expect.poll(async () => (await guestHeader.boundingBox())!.y).toBe(47);
  expect((await guestHeader.locator('.site-brand__wordmark').boundingBox())!.y).toBeGreaterThanOrEqual(47);
  await expect(guestHeader.getByRole('navigation', { name: 'Guest navigation' })).toBeVisible();
  await guestHeader.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('mobile dialogs and popovers respect safe-area insets', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 812 });
  await page.goto('/history');
  await page.evaluate(() => {
    for (const [side, value] of Object.entries({ top: 47, right: 24, bottom: 34, left: 24 })) {
      document.documentElement.style.setProperty(`--safe-area-${side}`, `${value}px`);
    }
  });
  const expectInSafeArea = async (selector: import('@playwright/test').Locator) => {
    const box = (await selector.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(24);
    expect(box.y).toBeGreaterThanOrEqual(47);
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 24);
    expect(box.y + box.height).toBeLessThanOrEqual(812 - 34);
  };
  await openHistoryFilters(page);
  await page.getByRole('combobox', { name: 'Date range' }).click();
  await expectInSafeArea(page.getByRole('listbox', { name: 'Date range' }));
  await page.getByRole('option', { name: 'Choose dates' }).click();
  await page.getByRole('button', { name: 'Choose from date from calendar' }).click();
  await expectInSafeArea(page.getByRole('region', { name: 'Choose a date' }));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expectInSafeArea(page.locator('.history-dialog'));
  await page.getByLabel('Task name (required)').fill('Safe area test');
  await page.getByRole('button', { name: 'Choose date from calendar' }).click();
  await expectInSafeArea(page.getByRole('region', { name: 'Choose a date' }));
});

test('mobile and tablet navigation uses touch-friendly tabs without clipping', async ({ page }) => {
  await setup(page);
  for (const width of [320, 390, 659, 660, 719, 720, 768, 1024, 1399]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/history');
    const header = page.locator('.site-header');
    const nav = header.getByRole('navigation', { name: 'Main navigation' });
    const tabs = nav.locator(':scope > a, :scope > button');
    const boxes = await tabs.evaluateAll((elements) => elements.map((element) => {
      const { x, y, width: itemWidth, height } = element.getBoundingClientRect();
      return { x, y, width: itemWidth, height };
    }));
    expect(boxes).toHaveLength(4);
    expect(boxes.every((box) => box.width >= 44 && box.height >= 44 && box.y === boxes[0]!.y)).toBe(true);
    expect(Math.max(...boxes.map((box) => box.width)) - Math.min(...boxes.map((box) => box.width))).toBeLessThan(1);
    expect((await header.boundingBox())!.height).toBeLessThan(160);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(nav.getByRole('link', { name: /history/i })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Preferences' })).toBeVisible();
  }
});

test('tablet header places the tab bar below the branding', async ({ page }) => {
  await setup(page);
  for (const width of [720, 768, 1024, 1399]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/stats');
    const header = page.locator('.site-header');
    const brand = (await header.locator('.site-brand').boundingBox())!;
    const nav = (await header.locator('.site-nav').boundingBox())!;
    expect(nav.y).toBeGreaterThanOrEqual(brand.y + brand.height);
    expect((await header.boundingBox())!.height).toBeLessThan(140);
    await expect(header.getByRole('link', { name: 'Preferences' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

test('focus date sits above the heading on mobile and tablet', async ({ page }) => {
  await setup(page);
  for (const width of [320, 719, 720, 768, 1024, 1399, 1400]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/focus');
    const heading = (await page.locator('.focus-heading h1').boundingBox())!;
    const date = (await page.locator('.focus-heading time').boundingBox())!;
    if (width <= 1399) {
      expect(date.y + date.height).toBeLessThanOrEqual(heading.y);
    } else {
      expect(date.x).toBeGreaterThanOrEqual(heading.x + heading.width);
    }
  }
});

test('mobile and tablet branding and primary headings are centered', async ({ page }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 719, 720, 768, 1024, 1399]) {
    await page.setViewportSize({ width, height: 812 });
    for (const path of ['/auth/login', '/focus', '/history', '/stats', '/preferences']) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const brand = page.locator(path === '/auth/login' ? '.auth-brand__wordmark' : '.site-brand__wordmark');
      const header = page.locator(path === '/auth/login' ? '.auth-header' : '.site-header');
      const expectCentered = async () => {
        const brandBox = (await brand.boundingBox())!;
        const headerBox = (await header.boundingBox())!;
        expect(brandBox.x + brandBox.width / 2).toBeCloseTo(headerBox.x + headerBox.width / 2, 0);
      };
      await expectCentered();
      const heading = page.locator('h1');
      await expect(heading).toHaveCSS('text-align', 'center');
      const headingBox = (await heading.boundingBox())!;
      const mainBox = (await page.locator('main').boundingBox())!;
      expect(headingBox.x + headingBox.width / 2).toBeCloseTo(mainBox.x + mainBox.width / 2, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      if (path === '/focus') {
        await page.evaluate(() => { document.querySelector('main')!.style.minHeight = '3000px'; window.scrollTo(0, 1000); });
        await expect(header).toHaveClass(/site-header--compact/);
        await expectCentered();
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 812 });
  for (const path of ['/focus', '/history', '/stats', '/preferences']) {
    await page.goto(path);
    await expect(page.locator('h1')).toHaveCSS('text-align', 'start');
  }
});

test('navigation actions remain keyboard accessible and sign out at each layout', async ({ page }) => {
  await setup(page);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/focus');
    const header = page.locator('.site-header');
    await header.getByRole('link', { name: 'VelvetFocus' }).focus();
    const names = width < 1400
      ? ['Focus', 'History', 'Stats', 'Preferences']
      : ['Focus', 'Session history', 'Stats', 'Preferences'];
    for (const name of names) {
      await page.keyboard.press('Tab');
      const action = header.getByRole('link', { name, exact: true });
      await expect(action).toBeFocused();
      await expect(action).toHaveCSS('outline-style', 'solid');
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Account Info' })).toBeVisible();
    const signOut = page.getByRole('button', { name: 'Sign out' });
    const detailsBox = (await page.locator('.profile-account__details').boundingBox())!;
    const signOutBox = (await signOut.boundingBox())!;
    expect(signOutBox.x).toBeCloseTo(detailsBox.x, 0);
    expect(signOutBox.y - (detailsBox.y + detailsBox.height)).toBeGreaterThanOrEqual(16);
    await page.keyboard.press('Tab');
    await signOut.focus();
    await expect(signOut).toBeFocused();
    await expect(signOut).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/auth\/login/);
    await expect(page.locator('app-toast .toast')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('velvetfocus.access-token'))).toBeNull();
  }
});

test('sign out remains available when preferences fail to load', async ({ page }) => {
  await setup(page);
  await page.route('**/api/users/me', (route) => route.fulfill({ status: 503 }));
  await page.goto('/preferences');
  await expect(page.getByRole('alert')).toContainText('Your profile didn’t load.');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/auth\/login/);
  expect(await page.evaluate(() => localStorage.getItem('velvetfocus.access-token'))).toBeNull();
  await expect(page.locator('app-toast .toast')).toHaveCount(0);
});

test('signing out pauses the running timer without a toast', async ({ page }) => {
  await setup(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('A task');
  await page.getByRole('button', { name: /^start$/i }).click();
  await expect.poll(async () => page.evaluate(() => {
    const saved = sessionStorage.getItem('velvetfocus.timer.ux-user');
    return saved ? JSON.parse(saved).deadline : null;
  })).not.toBeNull();
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Account Info' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/auth\/login/);
  await expect(page.locator('app-toast .toast')).toHaveCount(0);
  const saved = await page.evaluate(() => sessionStorage.getItem('velvetfocus.timer.ux-user'));
  expect(saved).toBeTruthy();
  expect(JSON.parse(saved!).deadline).toBeNull();
});

test('focused page controls scroll clear of the sticky header', async ({ page }) => {
  await setup(page);
  for (const width of [320, 660, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/preferences');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const field = page.getByLabel('Focus Minutes (required)');
    await field.focus();
    const fieldBox = (await field.boundingBox())!;
    const headerBox = (await page.locator('.site-header').boundingBox())!;
    expect(fieldBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--safe-area-top', '47px');
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await field.blur();
    await field.focus();
    const safeFieldBox = (await field.boundingBox())!;
    const safeHeaderBox = (await page.locator('.site-header').boundingBox())!;
    expect(safeFieldBox.y).toBeGreaterThanOrEqual(safeHeaderBox.y + safeHeaderBox.height);
  }
});

test('themes preview, save to the account, and revert unsaved changes', async ({ page }) => {
  await setup(page);
  let savedTheme = 'dark';
  let failSave = false;
  await page.route('**/api/users/me', (route) =>
    route.fulfill({ json: { user: { ...user, preferences: { ...user.preferences, theme: savedTheme } } } }),
  );
  await page.route('**/api/users/preferences', async (route) => {
    if (failSave) return route.fulfill({ status: 503 });
    savedTheme = route.request().postDataJSON().theme;
    return route.fulfill({ json: { user: { ...user, preferences: { ...user.preferences, theme: savedTheme } } } });
  });
  const choose = async (label: string) => {
    await page.getByRole('combobox', { name: 'Theme' }).click();
    await page.getByRole('option', { name: label }).click();
  };
  await page.goto('/preferences');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  for (const [label, theme] of [
    ['Moss & Moonlight', 'forest'],
    ['Midnight Blue', 'midnight'],
    ['Warm Ember', 'ember'],
    ['Dusty Rose', 'rose'],
  ]) {
    await choose(label);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    expect(savedTheme).toBe('dark');
  }
  await page.getByRole('button', { name: 'Save Preferences' }).click();
  await expect.poll(() => savedTheme).toBe('rose');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'rose');
  await expect(page.getByRole('combobox', { name: 'Theme' })).toContainText('Dusty Rose');
  await choose('Midnight Blue');
  failSave = true;
  await page.getByRole('button', { name: 'Save Preferences' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'rose');
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('dark theme uses the supplied palette for primary surfaces and states', async ({ page }) => {
  await setup(page);
  await page.goto('/focus');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 12, 28)');
  await expect(page.locator('.timer-panel')).toHaveCSS('background-color', 'rgb(32, 25, 47)');
  await expect(page.locator('.timer-circle')).toHaveCSS('border-top-color', 'rgb(245, 177, 129)');
  await expect(page.locator('.timer-panel .segmented button[aria-pressed="true"]')).toHaveCSS('background-color', 'rgb(72, 49, 70)');
  await expect(page.locator('.focus-extras')).toHaveCSS('background-color', 'rgb(44, 32, 55)');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /history/i }).click();
  await expect(page.locator('.timer-float')).toHaveCSS('background-color', 'rgb(44, 32, 55)');
  await expect(page.locator('.timer-float')).toHaveCSS('border-top-color', 'rgb(74, 55, 80)');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('background-color', 'rgb(42, 32, 57)');
});

test('floating timer fits narrow screens and can start a break without a task dialog', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/focus');
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await page.goto('/history');
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await expect(timer.getByText('Short break', { exact: true })).toBeVisible();
  const box = (await timer.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.height).toBeLessThanOrEqual(115);
  await timer.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(timer.getByRole('button', { name: 'Pause' })).toBeEnabled();
  await timer.getByRole('button', { name: 'More timer controls' }).click();
  await expect(timer.getByRole('button', { name: 'Reset' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Start a focus session' })).not.toBeVisible();
});

test('page clearance follows floating timer height as it expands and disappears', async ({ page }) => {
  await setup(page);
  await page.goto('/history');
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  const main = page.locator('main');
  const clearance = async () => main.evaluate((element) => parseFloat(getComputedStyle(element).paddingBottom));
  const timerHeight = async () => timer.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error('Timer is not an HTML element.');
    return element.offsetHeight;
  });
  const expectClearance = async () => {
    await expect.poll(async () => Math.abs((await clearance()) - (await timerHeight()) - 16)).toBeLessThan(1);
    await expect.poll(async () => {
      const height = await timerHeight();
      const scrollPadding = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom));
      return Math.abs(scrollPadding - height - 16);
    }).toBeLessThan(1);
  };
  await expect(timer).toBeVisible();
  await expectClearance();
  expect(await clearance()).toBeLessThan(256);
  await page.setViewportSize({ width: 320, height: 812 });
  await expectClearance();
  const collapsed = await clearance();
  await timer.getByRole('button', { name: 'More timer controls' }).click();
  await expect.poll(clearance).toBeGreaterThan(collapsed);
  await expectClearance();
  await timer.getByRole('button', { name: 'More timer controls' }).click();
  await expectClearance();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(timer).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--floating-timer-height'))).toBe('');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--floating-timer-height').trim())).toBe('15rem');
  await expect(page.locator('main')).toHaveCSS('padding-bottom', '0px');
});

test('unsaved session warns before leaving and invalid form focuses first field', async ({ page }) => {
  await setup(page);
  await page.goto('/history');
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(page.getByLabel('Task name (required)')).toBeFocused();
  await page.getByLabel('Task name (required)').fill('Unsaved');
  expect(await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  })).toBe(true);
});

test('completion alerts are opt-in and notifications fire once', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.removeItem('velvetfocus.chime');
    localStorage.removeItem('velvetfocus.notifications');
    class FakeNotification {
      static permission = 'granted';
      static async requestPermission() { return 'granted'; }
      constructor() {
        const target = window as Window & { notificationCount?: number };
        target.notificationCount = (target.notificationCount ?? 0) + 1;
      }
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
  });
  await setup(page);
  await page.goto('/preferences');
  await expect(page.getByLabel('Play a gentle chime')).not.toBeChecked();
  await expect(page.getByLabel('Show browser notifications')).not.toBeChecked();
  await page.getByLabel('Show browser notifications').check();
  await expect(page.getByLabel('Show browser notifications')).toBeChecked();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await page.getByLabel('Task name').fill('Alert test');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('01:01');
  await expect.poll(() => page.evaluate(() => (window as Window & { notificationCount?: number }).notificationCount)).toBe(1);
  await page.clock.fastForward('00:05');
  expect(await page.evaluate(() => (window as Window & { notificationCount?: number }).notificationCount)).toBe(1);
});

test('completion alert options remain clear and keyboard accessible', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeAudioContext { async resume() {} }
    Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true });
  });
  await setup(page);
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/preferences');
  const chime = page.getByRole('checkbox', { name: 'Play a gentle chime' });
  const notifications = page.getByRole('checkbox', { name: 'Show browser notifications' });
  await expect(chime).not.toBeChecked();
  await expect(notifications).not.toBeChecked();
  await expect(page.getByText('These changes save right away in this browser, not to your account.')).toBeVisible();
  const minutes = page.getByLabel('Focus Minutes (required)');
  await minutes.fill('30');
  await chime.focus();
  await expect(chime).toBeFocused();
  await page.keyboard.press('Space');
  await expect(chime).toBeChecked();
  await expect(chime.locator('..')).toHaveCSS('border-color', 'rgb(245, 177, 129)');
  expect(await page.evaluate(() => localStorage.getItem('velvetfocus.chime'))).toBe('on');
  await expect(minutes).toHaveValue('30');
  await page.keyboard.press('Space');
  await expect(chime).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('login opens Focus while preserving protected return destinations', async ({ page }) => {
  await page.route('**/api/auth/login', (route) => route.fulfill({ json: { token: 'test-token', user } }));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page).toHaveTitle('Sign in | VelvetFocus');
  await page.reload();
  await expect(page).toHaveURL('/');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password');
  await page.getByRole('button', { name: /log\s?in/i }).click();
  await expect(page.getByRole('heading', { name: 'Make room for focus.' })).toBeVisible();
  await expect(page.locator('app-toast .toast')).toHaveCount(0);
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.goto('/history');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('test-password');
  await page.getByRole('button', { name: /log\s?in/i }).click();
  await expect(page.getByRole('heading', { name: 'Your focus, on record.' })).toBeVisible();
});

test('denied notifications remain off and show an actionable error', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem('velvetfocus.notifications');
    class FakeNotification {
      static permission = 'denied';
      static async requestPermission() { return 'denied'; }
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
  });
  await setup(page);
  await page.goto('/preferences');
  await page.getByLabel('Show browser notifications').click();
  await expect(page.getByRole('group', { name: 'Timer completion alerts' }).getByRole('alert')).toContainText('Notifications are blocked');
  await expect(page.getByLabel('Show browser notifications')).not.toBeChecked();
});

test('timer restores after refresh and reports when the enabled chime cannot play', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    class FakeAudioContext {
      state = 'running';
      currentTime = 0;
      async resume() {}
      destination = {};
      createOscillator() {
        return {
          frequency: { value: 0 },
          connect: () => ({ connect: () => {} }),
          start: () => {
            const target = window as Window & { chimeCount?: number };
            target.chimeCount = (target.chimeCount ?? 0) + 1;
          },
          stop: () => {},
        };
      }
      createGain() {
        return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} } };
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true });
  });
  await setup(page);
  await page.goto('/preferences');
  await page.getByLabel('Play a gentle chime').check();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await page.getByLabel('Task name').fill('Restore');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: 'Stats', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  const timer = page.getByRole('complementary', { name: 'Current timer' });
  await expect(timer).toContainText('00:50');
  const status = page.locator('app-toast').getByRole('status');
  await page.clock.fastForward('00:51');
  await expect(status).toContainText('Session saved.');
  if (page.viewportSize()!.width <= 719) {
    const toastBox = await page.locator('app-toast .toast').boundingBox();
    const timerBox = await timer.boundingBox();
    expect(toastBox!.y + toastBox!.height).toBeLessThanOrEqual(timerBox!.y);
  }
  expect(await page.evaluate(() => (window as Window & { chimeCount?: number }).chimeCount ?? 0)).toBe(0);
  await expect(timer.getByRole('alert')).toContainText('We couldn’t play the chime');
});

for (const fail of [false, true]) {
  test(`chime ${fail ? 'failure does not prevent saving' : 'plays once on completion'}`, async ({ page }) => {
    await page.clock.install();
    await page.addInitScript((shouldFail) => {
      class FakeAudioContext {
        state = 'running';
        currentTime = 0;
        async resume() {}
        destination = {};
        createOscillator() {
          if (shouldFail) throw new Error('Audio unavailable');
          return {
            frequency: { value: 0 },
            connect: () => ({ connect: () => {} }),
            start: () => {
              const target = window as Window & { chimeCount?: number };
              target.chimeCount = (target.chimeCount ?? 0) + 1;
            },
            stop: () => {},
          };
        }
        createGain() {
          return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} } };
        }
      }
      Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true });
    }, fail);
    await setup(page);
    await page.goto('/preferences');
    await page.getByLabel('Play a gentle chime').check();
    await page.getByRole('link', { name: 'Focus', exact: true }).click();
    await page.getByLabel('Task name').fill('Chime test');
    await page.getByRole('button', { name: /start/i }).click();
    await page.clock.fastForward('01:01');
    await expect(page.locator('app-toast').getByRole('status')).toContainText('Session saved.');
    expect(await page.evaluate(() => (window as Window & { chimeCount?: number }).chimeCount ?? 0)).toBe(fail ? 0 : 1);
    if (fail) await expect(page.getByRole('alert')).toContainText('We couldn’t play the chime');
  });
}
