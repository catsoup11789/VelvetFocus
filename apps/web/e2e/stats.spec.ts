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
  for (const [modifier, name, color] of [
    ['hours', 'Total hours focused', '--color-category-homework'],
    ['streak', 'Focus streak', '--color-category-coding'],
    ['category', 'Top category', '--color-category-custom'],
  ] as const) {
    const heading = page.locator(`.stats-metric--${modifier}`).getByRole('heading', { name });
    const icon = heading.locator('svg');
    await expect(heading).toHaveCSS('font-family', /Work Sans/);
    await expect(heading).toHaveCSS('border-left-width', '0px');
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
    const styles = await icon.evaluate((element, variable) => {
      const heading = element.parentElement!;
      const probe = document.createElement('span');
      probe.style.color = `var(${variable})`;
      heading.appendChild(probe);
      const expectedColor = getComputedStyle(probe).color;
      probe.remove();
      return {
        color: getComputedStyle(element).color,
        expectedColor,
        size: element.getBoundingClientRect().width,
        fontSize: parseFloat(getComputedStyle(heading).fontSize),
      };
    }, color);
    expect(styles.color).toBe(styles.expectedColor);
    expect(styles.size).toBeCloseTo(styles.fontSize * 1.1, 1);
  }
  await expect(page.getByRole('region', { name: 'Explore your focus' }).getByRole('heading', { name: 'Your week in focus' })).toBeVisible();
  const sections = await page.locator('.stats-period, .stats-summary, .stats-breakdown').evaluateAll(
    (elements) => elements.map((element) => element.getBoundingClientRect().top),
  );
  expect(sections[0]).toBeLessThan(sections[1]!);
  expect(sections[1]).toBeLessThan(sections[2]!);
  await expect(page.getByText('Coding', { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel('Daily focus minutes')).toHaveCount(1);
  await expect(page.locator('.bar').first()).toHaveCSS('animation-name', /bar-reveal$/);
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
  const controls = await page.locator('.stats-filter__week, .stats-filter__date').evaluateAll(
    (elements) => elements.map((element) => element.getBoundingClientRect().toJSON()),
  );
  if (page.viewportSize()!.width >= 720) {
    expect(controls[1]!.x).toBeGreaterThan(controls[0]!.x);
    expect(Math.abs(controls[1]!.y - controls[0]!.y)).toBeLessThan(1);
  } else {
    expect(controls[1]!.y).toBeGreaterThanOrEqual(controls[0]!.bottom);
  }
  await page.getByLabel('Choose any date').fill('Mar 8, 2026');
  await expect(page.getByText('Monday, Mar 2: 90 minutes')).toHaveCount(1);
  await expect(page.locator('.bar-chart__axis span')).toHaveText(['100', '75', '50', '25', '0']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => page.locator('.bar').first().evaluate((bar) =>
    bar.getBoundingClientRect().height / bar.closest('.bar-chart__plot')!.getBoundingClientRect().height,
  )).toBeGreaterThan(0.89);
  const barSizes = await page.locator('.bar').evaluateAll((bars) => bars.map((bar) => ({
    height: bar.getBoundingClientRect().height,
    plot: bar.closest('.bar-chart__plot')!.getBoundingClientRect().height,
  })));
  expect(barSizes[0]!.height / barSizes[0]!.plot).toBeCloseTo(0.9, 2);
  expect(barSizes[1]!.height / barSizes[1]!.plot).toBeCloseTo(0.6, 2);
  expect(barSizes[2]!.height).toBe(0);
  await expect(page.locator('.bar').nth(2)).toHaveClass(/bar--zero/);
  expect(await page.locator('.bar').nth(2).evaluate((bar) => getComputedStyle(bar, '::after').height)).toBe('3px');
  await expect(page.locator('.bar').first()).not.toHaveClass(/bar--zero/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.getByText('You made time for focus this week. Keep finding your rhythm.')).toBeVisible();
  await expect(page.getByText('Selected week: Mar 2, 2026 – Mar 8, 2026')).toBeVisible();
  expect(new Date(queries[2]!.from).getDate()).toBe(2);
  expect(new Date(queries[2]!.to).getDate()).toBe(9);
  await page.setViewportSize({ width: 320, height: 812 });
  const chartBounds = await page.locator('.bar-chart').evaluate((chart) => {
    const bounds = chart.getBoundingClientRect();
    return [...chart.querySelectorAll('.bar-column small, .bar-chart__axis span')].filter((label) => {
      const box = label.getBoundingClientRect();
      return box.left < bounds.left - 1 || box.right > bounds.right + 1;
    }).map((label) => ({ text: label.textContent, left: label.getBoundingClientRect().left, right: label.getBoundingClientRect().right, chartLeft: bounds.left, chartRight: bounds.right }));
  });
  expect(chartBounds).toEqual([]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.bar').first()).toHaveCSS('animation-duration', '1e-05s');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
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

test('streak encouragement reflects the days active in the selected week', async ({ page }) => {
  let activeDays = 7;
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/analytics/summary**', (route) => route.fulfill({
    json: {
      totalMinutes: activeDays * 25,
      sessionCount: activeDays,
      streak: activeDays,
      streakAsOf: '2026-03-08',
      daily: Array.from({ length: activeDays }, (_, index) => ({
        date: `2026-03-0${index + 2}`,
        minutes: 25,
      })),
      categories: activeDays ? [{ name: 'Coding', minutes: activeDays * 25, count: activeDays }] : [],
    },
  }));
  await page.goto('/stats');
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Choose a week' }).click();
  await page.getByLabel('Choose any date').fill('Mar 8, 2026');
  await expect(page.getByText('You showed up every day this week!')).toBeVisible();
  activeDays = 4;
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Last week' }).click();
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Choose a week' }).click();
  await expect(page.getByText('You made room for focus throughout the week.')).toBeVisible();
  activeDays = 1;
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Last week' }).click();
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Choose a week' }).click();
  await expect(page.getByText('You made time for focus this week. That matters.')).toBeVisible();
  activeDays = 0;
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Last week' }).click();
  await expect(page.getByText('Every focus session is a fresh start.')).toBeVisible();
});

test('category chart separates segments without hiding small categories or splitting a single category', async ({ page }) => {
  let categories = [
    { name: 'Coding', minutes: 99, count: 1 },
    { name: 'Reading', minutes: 1, count: 1 },
  ];
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/analytics/summary**', (route) => route.fulfill({
    json: { totalMinutes: 100, sessionCount: 2, streak: 1, streakAsOf: '2026-03-08',
      daily: [], categories },
  }));
  await page.goto('/stats');
  const circles = page.locator('.donut circle');
  await expect(circles).toHaveCount(2);
  const segments = await circles.evaluateAll((elements) => elements.map((element) => ({
    length: Number(element.getAttribute('stroke-dasharray')!.split(' ')[0]),
    offset: Number(element.getAttribute('stroke-dashoffset')),
  })));
  expect(segments[0]!.length).toBeCloseTo(98.5);
  expect(segments[1]!.length).toBeCloseTo(0.5);
  expect(-segments[1]!.offset - (-segments[0]!.offset + segments[0]!.length)).toBeCloseTo(0.5);
  expect(100 - segments[0]!.offset - (-segments[1]!.offset + segments[1]!.length)).toBeCloseTo(0.5);
  categories = [{ name: 'Coding', minutes: 100, count: 1 }];
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Last week' }).click();
  await expect(circles).toHaveCount(1);
  await expect(circles.first()).toHaveAttribute('stroke-dasharray', '100 0');
  await expect(page.getByText('Coding', { exact: true }).last()).toBeVisible();
});

test('category chart draws its segments on load and respects reduced motion', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/analytics/summary**', (route) => route.fulfill({
    json: {
      totalMinutes: 100, sessionCount: 2, streak: 1, streakAsOf: '2026-03-08',
      daily: [], categories: [
        { name: 'Coding', minutes: 75, count: 1 },
        { name: 'Reading', minutes: 25, count: 1 },
      ],
    },
  }));
  await page.goto('/stats');
  const circles = page.locator('.donut circle');
  await expect(circles).toHaveCount(2);
  const sizes = await circles.evaluateAll((elements) => elements.map((element) => {
    const animation = element.getAnimations()[0];
    if (!animation) throw new Error('Expected chart reveal animation');
    animation.pause();
    const target = Number(element.getAttribute('stroke-dasharray')!.split(' ')[0]);
    animation.currentTime = 0;
    const start = parseFloat(getComputedStyle(element).strokeDasharray);
    animation.currentTime = 300;
    const middle = parseFloat(getComputedStyle(element).strokeDasharray);
    animation.finish();
    const end = parseFloat(getComputedStyle(element).strokeDasharray);
    return { start, middle, end, target };
  }));
  for (const { start, middle, end, target } of sizes) {
    expect(start).toBeCloseTo(0);
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(target);
    expect(end).toBeCloseTo(target);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(circles.first()).toHaveCSS('animation-name', 'none');
  const reduced = await circles.evaluateAll((elements) => elements.map((element) => ({
    actual: parseFloat(getComputedStyle(element).strokeDasharray),
    expected: Number(element.getAttribute('stroke-dasharray')!.split(' ')[0]),
  })));
  for (const { actual, expected } of reduced) expect(actual).toBeCloseTo(expected);
});

test('daily chart highlights today only and leaves space below labels', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 2, 4, 12) });
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/analytics/summary**', (route) => route.fulfill({
    json: {
      totalMinutes: 75, sessionCount: 3, streak: 3, streakAsOf: '2026-03-04',
      daily: [
        { date: '2026-03-03', minutes: 25 },
        { date: '2026-03-04', minutes: 25 },
        { date: '2026-03-05', minutes: 25 },
      ],
      categories: [{ name: 'Coding', minutes: 75, count: 3 }],
    },
  }));
  await page.goto('/stats');
  const columns = page.locator('.bar-column');
  const today = page.locator('.bar-column--today');
  await expect(today).toHaveCount(1);
  await expect(today.locator('small')).toHaveText(/Wed\s*Mar 4/);
  await expect(today.locator('.bar')).toHaveCSS('background-color', 'rgb(236, 163, 152)');
  await expect(columns.last().locator('.bar')).toHaveCSS('background-color', 'rgb(154, 131, 206)');
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const gap = await page.locator('.bar-chart').evaluate((chart) => {
      const bottom = Math.max(...[...chart.querySelectorAll('.bar-column small')].map((label) => label.getBoundingClientRect().bottom));
      const text = chart.parentElement!.querySelector('p:last-child')!.getBoundingClientRect();
      return text.top - bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(16);
    const labelSpacing = await columns.first().locator('small').evaluate((label) => {
      const [day, date] = label.querySelectorAll('span');
      const first = day!.getBoundingClientRect();
      const second = date!.getBoundingClientRect();
      return second.top >= first.bottom ? second.top - first.bottom : second.left - first.right;
    });
    expect(labelSpacing).toBeGreaterThan(0);
    const labels = await columns.locator('small').evaluateAll((items) =>
      items.map((item) => {
        const { left, right } = item.getBoundingClientRect();
        return { left, right };
      }),
    );
    for (let index = 1; index < labels.length; index++) {
      expect(labels[index].left).toBeGreaterThanOrEqual(labels[index - 1].right);
    }
  }
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'Last week' }).click();
  await expect(today).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Week' }).click();
  await page.getByRole('option', { name: 'This week' }).click();
  await expect(today.locator('small')).toHaveText(/Wed\s*Mar 4/);
  await page.clock.fastForward('12:01:00');
  await expect(today.locator('small')).toHaveText(/Thu\s*Mar 5/);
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

        test('calendar chooses the correct local week across a year boundary', async ({ page }) => {
          const queries: string[] = [];
          await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
          await page.route('**/api/analytics/summary**', (route) => {
            queries.push(new URL(route.request().url()).searchParams.get('from') ?? '');
            return route.fulfill({ json: { totalMinutes: 0, sessionCount: 0, daily: [], categories: [], streak: 0, streakAsOf: '2026-01-01' } });
          });
          await page.goto('/stats');
          await page.getByRole('combobox', { name: 'Week' }).click();
          await page.getByRole('option', { name: 'Choose a week' }).click();
          const date = page.getByLabel('Choose any date');
          await date.fill('Jan 1, 2026');
          await expect(page.getByText('Selected week: Dec 29, 2025 – Jan 4, 2026')).toBeVisible();
          await expect.poll(() => queries.at(-1)).toBe(await page.evaluate(() => new Date(2025, 11, 29).toISOString()));
          await page.getByRole('button', { name: 'Choose date from calendar' }).click();
          const calendar = page.getByRole('region', { name: 'Choose a date' });
          await expect(calendar).toBeVisible();
          await page.setViewportSize({ width: 320, height: 812 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
          await page.addScriptTag({ content: axe.source });
          for (const theme of ['dark', 'light']) {
            await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
            const violations = await page.evaluate(async () => {
              const result = await (window as Window & { axe: typeof axe }).axe.run(document, {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
              });
              return result.violations.map(({ id, help }) => ({ id, help }));
            });
            expect(violations).toEqual([]);
          }
          await expect(calendar.getByRole('button', { name: /January 1, 2026/ })).toBeFocused();
          await page.keyboard.press('ArrowRight');
          await expect(calendar.getByRole('button', { name: /January 2, 2026/ })).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(date).toHaveValue('Jan 2, 2026');
          await expect(page.getByText('Selected week: Dec 29, 2025 – Jan 4, 2026')).toBeVisible();
          await date.fill('Feb 30, 2026');
          await expect(page.getByText('Choose a date to see its Monday–Sunday week in your stats.')).toBeVisible();
          await expect(page.getByText(/Selected week:/)).toHaveCount(0);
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
