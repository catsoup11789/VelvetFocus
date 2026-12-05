import { expect, test } from '@playwright/test';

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

test('category pills stay compact with centered touch-friendly remove controls', { tag: '@mobile-only' }, async ({ page }) => {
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

test('sticky header keeps branding and navigation inside the mobile safe area', { tag: '@mobile-only' }, async ({ page }) => {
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

test('guest sticky header stays inside the mobile safe area', { tag: '@mobile-only' }, async ({ page }) => {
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
