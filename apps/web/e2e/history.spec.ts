import { expect, test } from '@playwright/test';
import axe from 'axe-core';
import { openHistoryFilters } from './history-filters';

const profile = {
  id: 'user-1',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    selectedTrack: 'chapter-by-lamplight',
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
  const checkDateTimeLayout = async () => {
    const dialog = page.getByRole('dialog');
    const date = dialog.getByLabel('Date', { exact: true });
    const time = dialog.getByLabel('Time (AM/PM)');
    const calendar = dialog.getByRole('button', { name: 'Choose date from calendar' });
    await expect(date).toHaveAttribute('required', '');
    await expect(time).toHaveAttribute('required', '');
    await expect(dialog.getByLabel('Notes', { exact: true })).not.toHaveAttribute('required', '');
    await expect(dialog.getByText('Date and time', { exact: true })).toHaveCount(0);
    const dateBox = (await date.boundingBox())!;
    const calendarBox = (await calendar.boundingBox())!;
    const timeBox = (await time.boundingBox())!;
    expect(calendarBox.width).toBeGreaterThanOrEqual(44);
    expect(calendarBox.height).toBeGreaterThanOrEqual(44);
    expect(calendarBox.x + calendarBox.width).toBeLessThanOrEqual(dateBox.x + dateBox.width + 1);
    expect(calendarBox.x).toBeGreaterThan(dateBox.x);
    if (page.viewportSize()!.width > 400) {
      expect(timeBox.y).toBeCloseTo(dateBox.y, 0);
    } else {
      expect(timeBox.y).toBeGreaterThan(dateBox.y);
    }
  };
  await page.getByRole('button', { name: 'Add Manual Session' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await checkDateTimeLayout();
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
  await expect(page.locator('.history-card h3')).toHaveCSS('font-family', /Work Sans/);
  await expect(page.locator('.history-card h3')).toHaveCSS('font-weight', '700');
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
  await openHistoryFilters(page);
  await page.getByLabel('Search by task name').fill('missing');
  await expect(
    page.getByRole('heading', { name: 'No sessions match these filters.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Edit Read a chapter' }).filter({ visible: true }).click();
  await checkDateTimeLayout();
  await page.getByLabel('Task name (required)').fill('Finished chapter');
  await page.getByRole('button', { name: 'Save session' }).click();
  await expect(
    page.getByText('Finished chapter', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  const deleteButton = page.getByRole('button', { name: 'Delete Finished chapter' }).filter({ visible: true });
  await deleteButton.click();
  const confirmation = page.getByRole('alertdialog', { name: 'Delete session?' });
  await expect(confirmation).toContainText('Finished chapter');
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(deleteButton).toBeFocused();
  await expect(page.getByText('Finished chapter', { exact: true }).filter({ visible: true })).toBeVisible();
  await page
    .getByRole('button', { name: 'Delete Finished chapter' })
    .filter({ visible: true })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete session' }).click();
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
  await openHistoryFilters(page);
  await page.getByLabel('Search by task name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Category', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Date range')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Add Manual Session' })).toBeFocused();
});

test('mobile filters stay compact and usable with custom dates', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: ['Coding'] },
  }));
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/history');
  const toggle = page.getByRole('button', { name: 'Filter sessions' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByLabel('Search by task name')).not.toBeVisible();
  expect((await page.locator('.history-filters').boundingBox())!.height).toBeLessThan(80);
  const [toggleBox, chevronBox] = await Promise.all([
    toggle.boundingBox(), toggle.locator('.history-filters__chevron').boundingBox(),
  ]);
  expect(chevronBox!.y + chevronBox!.height / 2).toBeCloseTo(toggleBox!.y + toggleBox!.height / 2, 0);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByLabel('Search by task name');
  const category = page.getByRole('combobox', { name: 'Category' });
  const range = page.getByRole('combobox', { name: 'Date range' });
  const [searchBox, categoryBox, rangeBox] = await Promise.all([
    search.boundingBox(), category.boundingBox(), range.boundingBox(),
  ]);
  expect(searchBox!.width).toBeGreaterThan(categoryBox!.width);
  expect(categoryBox!.y).toBe(rangeBox!.y);
  expect(categoryBox!.x + categoryBox!.width).toBeLessThan(rangeBox!.x);
  expect(categoryBox!.height).toBeGreaterThanOrEqual(44);
  expect(rangeBox!.height).toBeGreaterThanOrEqual(44);
  await category.click();
  await page.getByRole('option', { name: 'Coding' }).click();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('Active');
  await expect(category).not.toBeVisible();
  await toggle.click();
  await expect(category).toContainText('Coding');
  await range.click();
  await page.getByRole('option', { name: 'Choose dates' }).click();
  await expect(page.getByRole('textbox', { name: 'From date', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'To date', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose from date from calendar' }).click();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toBeVisible();
  await toggle.click();
  await expect(toggle).toBeFocused();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toBeFocused();
  await expect(toggle).not.toContainText('Active');
  await expect(page.getByRole('textbox', { name: 'From date', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('filter visibility and calendar follow viewport changes', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 812 });
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/history');
  const search = page.getByLabel('Search by task name');
  await expect(search).toBeVisible();
  await page.getByRole('combobox', { name: 'Date range' }).click();
  await page.getByRole('option', { name: 'Choose dates' }).click();
  await page.getByRole('button', { name: 'Choose from date from calendar' }).click();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 812 });
  const toggle = page.getByRole('button', { name: /Filter sessions/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(search).not.toBeVisible();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toHaveCount(0);
  await toggle.click();
  await expect(page.getByRole('textbox', { name: 'From date', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Choose a date' })).toHaveCount(0);
  await toggle.click();
  await page.setViewportSize({ width: 900, height: 812 });
  await expect(search).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'From date', exact: true })).toBeVisible();
});

test('filter toolbar and result summary stay clear with matching sessions', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: {
      sessions: [{ id: '1', taskName: 'Write', category: 'Coding', durationMinutes: 25, notes: '', completedAt: '2026-03-08T12:00:00Z', isManual: true }],
      total: 1, totalMinutes: 25, page: 1, limit: 8, categories: ['Coding'],
    },
  }));
  await page.goto('/history');
  await openHistoryFilters(page);
  const filters = page.getByRole('form', { name: 'Filter sessions' });
  const summary = page.locator('.history-summary');
  await expect(summary).toContainText('1 session');
  await expect(summary).toContainText('25m focused');
  await expect(filters.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  await page.getByLabel('Search by task name').fill('Write');
  await expect(summary).toContainText('1 session matching filters');
  await expect(filters.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByLabel('Search by task name')).toBeFocused();
  await expect(summary).toContainText('1 session');
  await expect(filters.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('button', { name: 'Edit Write' }).filter({ visible: true })).toContainText('Edit');
  await expect(page.getByRole('button', { name: 'Delete Write' }).filter({ visible: true })).toContainText('Delete');
  const row = (await page.locator('.history-table tbody tr').boundingBox())!;
  const action = (await page.getByRole('button', { name: 'Edit Write' }).filter({ visible: true }).boundingBox())!;
  expect(row.height).toBeLessThanOrEqual(54);
  expect(action.height).toBeGreaterThanOrEqual(44);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const results = page.locator(width < 720 ? '.history-cards' : '.history-table-wrap');
    const resultBox = (await results.boundingBox())!;
    const pagination = (await page.getByRole('navigation', { name: 'Session pages' }).boundingBox())!;
    expect(pagination.y - (resultBox.y + resultBox.height)).toBeGreaterThanOrEqual(16);
  }
});

test('invalid custom dates identify earlier results as stale', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
  await openHistoryFilters(page);
  await page.getByRole('combobox', { name: 'Date range' }).click();
  await page.getByRole('option', { name: 'Choose dates' }).click();
  await page.getByLabel('From date', { exact: true }).fill('Feb 30, 2024');
  await expect(page.getByRole('alert')).toContainText('Enter valid dates');
  await expect(page.locator('.history-summary')).toContainText('Last loaded: 0 sessions');
  await expect(page.getByRole('heading', { name: 'No sessions match these filters.' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet.' })).toBeVisible();
});

test('sorts matching sessions across pages on table and mobile cards', async ({ page }) => {
  const records = Array.from({ length: 10 }, (_, index) => ({
    id: `${index}`, taskName: `Task ${String.fromCharCode(74 - index)}`,
    category: index % 2 ? 'Reading' : 'Coding', durationMinutes: (index + 1) * 5,
    notes: '', completedAt: `2026-03-${String(index + 1).padStart(2, '0')}T12:00:00Z`, isManual: true,
  }));
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const field = params.get('sortBy') ?? 'completedAt';
    const direction = params.get('sortDirection') === 'asc' ? 1 : -1;
    const number = Number(params.get('page') ?? 1);
    const filtered = records.filter((record) => record.taskName.toLowerCase().includes((params.get('q') ?? '').toLowerCase()));
    const sorted = [...filtered].sort((a, b) => {
      if (field === 'durationMinutes') return direction * (a.durationMinutes - b.durationMinutes);
      if (field === 'taskName' || field === 'category' || field === 'completedAt') {
        return direction * a[field].localeCompare(b[field]);
      }
      throw new Error(`Unexpected sort field: ${field}`);
    });
    return route.fulfill({ json: {
      sessions: sorted.slice((number - 1) * 8, number * 8), total: sorted.length,
      totalMinutes: filtered.reduce((sum, record) => sum + record.durationMinutes, 0),
      page: number, limit: 8, categories: ['Coding', 'Reading'],
    } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/history');
  const table = page.locator('.history-table');
  const header = table.locator('thead tr');
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(53);
  for (const button of await table.locator('.history-sort').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const date = table.getByRole('columnheader', { name: /Date/ });
  await expect(date).toHaveAttribute('aria-sort', 'descending');
  await expect(table.locator('tbody tr').first()).toContainText('Task A');
  await page.getByRole('button', { name: 'Page 2', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Page 2', exact: true })).toHaveAttribute('aria-current', 'page');
  const task = table.getByRole('columnheader', { name: /Task name/ });
  await task.getByRole('button').press('Enter');
  await expect(task).toHaveAttribute('aria-sort', 'ascending');
  await expect(date).not.toHaveAttribute('aria-sort');
  await expect(table.locator('tbody tr').first()).toContainText('Task A');
  await expect(page.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute('aria-current', 'page');
  await task.getByRole('button').press('Enter');
  await expect(task).toHaveAttribute('aria-sort', 'descending');
  await expect(table.locator('tbody tr').first()).toContainText('Task J');
  await table.getByRole('button', { name: 'Duration' }).click();
  await expect(table.getByRole('columnheader', { name: /Duration/ })).toHaveAttribute('aria-sort', 'ascending');
  await expect(table.locator('tbody tr').first()).toContainText('Task J');

  await page.setViewportSize({ width: 320, height: 812 });
  const sort = page.getByRole('combobox', { name: 'Sort sessions' });
  await expect(sort).toContainText('Duration: shortest first');
  await sort.click();
  await page.getByRole('option', { name: 'Duration: longest first' }).click();
  await expect(page.locator('.history-card').first()).toContainText('Task A');
  await openHistoryFilters(page);
  await page.getByLabel('Search by task name').fill('Task B');
  await expect(page.locator('.history-card')).toHaveCount(1);
  await expect(page.locator('.history-card').first()).toContainText('Task B');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('keeps the previous sort labeled correctly when sorting fails', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  let fail = true;
  await page.route('**/api/sessions**', (route) => {
    const sortBy = new URL(route.request().url()).searchParams.get('sortBy');
    if (sortBy === 'taskName' && fail) {
      fail = false;
      return route.fulfill({ status: 500, json: { message: 'Please try again.' } });
    }
    return route.fulfill({ json: {
      sessions: [{ id: '1', taskName: 'Read', category: 'Reading', durationMinutes: 25, notes: '', completedAt: '2026-03-08T12:00:00Z', isManual: true }],
      total: 1, totalMinutes: 25, page: 1, limit: 8, categories: ['Reading'],
    } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/history');
  const date = page.getByRole('columnheader', { name: /Date/ });
  const task = page.getByRole('columnheader', { name: /Task name/ });
  await task.getByRole('button').click();
  await expect(page.getByRole('alert')).toContainText('Sessions didn’t load.');
  await expect(page.locator('.history-summary')).toContainText('Last loaded:');
  await expect(date).toHaveAttribute('aria-sort', 'descending');
  await expect(task).not.toHaveAttribute('aria-sort');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(task).toHaveAttribute('aria-sort', 'ascending');
  await expect(date).not.toHaveAttribute('aria-sort');
});

test('numbered pagination navigates pages and collapses long ranges', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  await page.route('**/api/sessions**', (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page') ?? 1);
    return route.fulfill({
      json: {
        sessions: [{ id: `${number}`, taskName: `Page ${number} task`, category: 'Coding', durationMinutes: 25, notes: '', completedAt: '2026-03-08T12:00:00Z', isManual: true }],
        total: 80, totalMinutes: 2000, page: number, limit: 8, categories: ['Coding'],
      },
    });
  });
  await page.goto('/history');
  const nav = page.getByRole('navigation', { name: 'Session pages' });
  await expect(nav.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await expect(nav.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Page 10' })).toBeVisible();
  await nav.getByRole('button', { name: 'Page 2', exact: true }).click();
  await expect(nav.getByRole('button', { name: 'Page 2', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Page 2', exact: true })).toBeFocused();
  await nav.getByRole('button', { name: 'Page 10' }).click();
  await expect(nav.getByRole('button', { name: 'Page 10' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Next' })).toBeDisabled();
  await nav.getByRole('button', { name: 'Previous' }).click();
  await expect(nav.getByRole('button', { name: 'Page 9' })).toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({ width: 320, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('a response for earlier filters is not labeled as matching a new search', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: profile } }));
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  let requests = 0;
  await page.route('**/api/sessions**', async (route) => {
    requests++;
    if (requests === 1) await pending;
    await route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    });
  });
  await page.goto('/history');
  await expect.poll(() => requests).toBe(1);
  await openHistoryFilters(page);
  await page.getByLabel('Search by task name').fill('new search');
  release();
  await expect(page.locator('.history-summary')).toContainText('Last loaded: 0 sessions');
  await expect(page.getByRole('heading', { name: 'No sessions match these filters.' })).toHaveCount(0);
  await page.clock.fastForward(350);
  await expect(page.getByRole('heading', { name: 'No sessions match these filters.' })).toBeVisible();
  await expect(page.locator('.history-summary')).toContainText('0 sessions matching filters');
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
