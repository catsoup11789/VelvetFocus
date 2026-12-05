import { expect, test } from '@playwright/test';
import axe from 'axe-core';

test('stats display totals and charts, support weeks and reflow accessibly', async ({ page }) => {
  const queries: { from: string; to: string }[] = [];
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/analytics/summary**', (route) => {
    const url = new URL(route.request().url());
    queries.push({ from: url.searchParams.get('from') ?? '', to: url.searchParams.get('to') ?? '' });
    return route.fulfill({
      json: {
        totalMinutes: 150,
        sessionCount: 3,
        streak: 2,
        streakAsOf: '2026-03-08',
        daily: [
          { date: '2026-03-02', minutes: 90 },
          { date: '2026-03-03', minutes: 60 },
        ],
        categories: [
          { name: 'Coding', minutes: 90, count: 2 },
          { name: 'Reading', minutes: 60, count: 1 },
        ],
      },
    });
  });
  await page.goto('/stats');
  await expect(
    page.getByRole('heading', { name: 'Little sessions. Lasting habits.' }),
  ).toBeVisible();
  await expect(page.getByText('2.5').first()).toBeVisible();
  await expect(page.getByText('3 completed sessions')).toBeVisible();
  await expect(page.getByText('2 days')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your selected week' })).toContainText('Selected week:');
  await expect(page.getByRole('heading', { name: 'Focus streak', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Explore your focus' }).getByRole('heading', { name: 'Your week in focus' })).toBeVisible();
  await expect(page.getByText('Coding', { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel('Daily focus minutes')).toHaveCount(1);
  await expect(page.locator('.donut circle').nth(0)).toHaveClass('chart-coding');
  await expect(page.locator('.donut circle').nth(1)).toHaveClass('chart-reading');
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Last week' }).click();
  await expect(page.getByRole('combobox', { name: 'Week' })).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => queries.length).toBe(2);
  expect(new Date(queries[1]!.from).getTime()).toBeLessThan(new Date(queries[0]!.from).getTime());
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Choose a week' }).click();
  await expect(page.getByText('Choose a date to see its Monday–Sunday week in your stats.')).toBeVisible();
  await expect(page.getByText('Choose a date to see its Monday–Sunday week in your stats.')).toHaveCount(1);
  await page.getByLabel('Choose any date').fill('Mar 8, 2026');
  await expect(page.getByText('Monday, Mar 2: 90 minutes')).toHaveCount(1);
  await expect(page.locator('.bar-chart__axis span')).toHaveText(['100', '75', '50', '25', '0']);
  await expect(page.getByText('You made time for focus this week. Keep finding your rhythm.')).toBeVisible();
  await expect(page.getByText('Selected week: Mar 2, 2026 – Mar 8, 2026')).toBeVisible();
  expect(new Date(queries[2]!.from).getDate()).toBe(2);
  expect(new Date(queries[2]!.to).getDate()).toBe(9);
  await page.setViewportSize({ width: 320, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.addScriptTag({ content: axe.source });
  for (const theme of ['dark', 'light']) {
    await page.evaluate(
      async (value) => {
        document.documentElement.setAttribute('data-theme', value);
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      },
      theme,
    );
    const violations = await page.evaluate(async () => {
      const result = await (window as Window & { axe: typeof axe }).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return result.violations.map(({ id, help, nodes }) => ({ id, help, targets: nodes.map((node) => ({ target: node.target, summary: node.failureSummary })) }));
    });
    expect(violations).toEqual([]);
  }
});

test('stats recover from loading errors and explain an empty week', async ({ page }) => {
  let attempts = 0;
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/analytics/summary**', (route) => {
    attempts++;
    return attempts === 1
      ? route.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } })
      : route.fulfill({
          json: {
            totalMinutes: 0,
            sessionCount: 0,
            daily: [],
            categories: [],
            streak: 0,
            streakAsOf: '2026-03-08',
          },
        });

  });
  await page.goto('/stats');
  await expect(page.getByRole('alert')).toContainText('Stats didn’t load.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No sessions in this week yet.')).toBeVisible();
  await expect(
    page.getByText('Add or complete a session to see your category breakdown.'),
  ).toBeVisible();
});
