import { expect, test } from '@playwright/test';
import axe from 'axe-core';

test('home-screen metadata and icons are available without offline caching', async ({ page, request }) => {
  await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
  await page.goto('/auth/login');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const baseUri = await page.evaluate(() => document.baseURI);
  const response = await request.get(new URL(manifestHref!, baseUri).href);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  const cdp = await page.context().newCDPSession(page);
  const parsedManifest = await cdp.send('Page.getAppManifest');
  expect(parsedManifest.errors).toEqual([]);
  await cdp.detach();
  expect(manifest).toMatchObject({
    id: '/',
    name: 'VelvetFocus',
    short_name: 'VelvetFocus',
    start_url: '/focus',
    scope: '/',
    display: 'standalone',
    background_color: '#110C1C',
    theme_color: '#110C1C',
  });
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', manifest.theme_color);
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'VelvetFocus');

  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  const icons: { src: string; size: number }[] = [
    { src: appleIcon!, size: 180 },
    ...manifest.icons.map((icon: { src: string; sizes: string; type: string; purpose: string }) => {
      expect(icon.type).toBe('image/png');
      expect(icon.purpose.split(' ')).toEqual(expect.arrayContaining(['any', 'maskable']));
      const size = Number(icon.sizes.split('x')[0]);
      expect(icon.sizes).toBe(`${size}x${size}`);
      return { src: icon.src, size };
    }),
  ];
  expect(icons.map(({ size }) => size)).toEqual([180, 192, 512]);
  for (const { src, size } of icons) {
    const imageResponse = await request.get(new URL(src, baseUri).href);
    expect(imageResponse.ok()).toBe(true);
    expect(imageResponse.headers()['content-type']).toContain('image/png');
    const dimensions = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, src);
    expect(dimensions).toEqual([size, size]);
  }
  await page.goto(manifest.start_url);
  await expect(page).toHaveURL(/\/auth\/login\?returnUrl=%2Ffocus/);
  await expect(page.getByRole('heading', { name: 'Welcome in' })).toBeVisible();
  const registrations = await page.evaluate(async () =>
    'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0,
  );
  expect(registrations).toBe(0);
});

test('home-screen launch opens focus when already signed in', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: {
      id: 'install-user', username: 'River', email: 'river@example.test', categories: ['Coding'],
      preferences: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, selectedTrack: 'random', audioMode: 'mute' },
    } },
  }));
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
  await page.goto('/focus');
  await expect(page).toHaveURL(/\/focus$/);
  await expect(page.getByRole('heading', { name: 'Make room for focus.' })).toBeVisible();
});

for (const mode of ['guest', 'account'] as const) {
  test(`home-screen suggestion follows a completed ${mode} focus session and stays dismissed`, async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Safari/605.1' });
    });
    if (mode === 'account') {
      await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
      await page.route('**/api/users/me', (route) => route.fulfill({
        json: { user: {
          id: 'install-user', username: 'River', email: 'river@example.test', categories: ['Coding'],
          preferences: { focusMinutes: 1, shortBreakMinutes: 5, longBreakMinutes: 15, selectedTrack: 'random', audioMode: 'mute' },
        } },
      }));
      await page.route('**/api/sessions**', (route) => route.request().method() === 'POST'
        ? route.fulfill({ json: { session: {} } })
        : route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
    }
    await page.goto(mode === 'guest' ? '/guest' : '/focus');
    const suggestion = page.getByRole('region', { name: 'Keep VelvetFocus close' });
    await expect(suggestion).toHaveCount(0);
    await page.getByLabel('Task name').fill('A focus session');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.fastForward(mode === 'guest' ? '25:01' : '01:01');
    await expect(suggestion).toContainText('In Safari, tap Share, then Add to Home Screen.');
    await expect(suggestion).toContainText('still needs an internet connection');
    if (mode === 'guest') await expect(suggestion).toContainText('Guest sessions may not carry over');
    await page.setViewportSize({ width: 320, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async () =>
      (await (window as Window & { axe: typeof axe }).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id),
    );
    expect(violations).toEqual([]);
    await suggestion.getByRole('button', { name: 'Dismiss' }).click();
    await expect(suggestion).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'Focus', exact: true }).click();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.fastForward(mode === 'guest' ? '25:01' : '01:01');
    await expect(suggestion).toHaveCount(0);
  });
}

for (const [platform, standalone] of [['android', false], ['ios', true], ['desktop', false]] as const) {
  test(`home-screen suggestion handles ${platform}${standalone ? ' standalone' : ''}`, async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(({ platform, standalone }) => {
      Object.defineProperty(navigator, 'userAgent', {
        value: platform === 'ios' ? 'Mozilla/5.0 (iPhone) Safari/605.1'
          : platform === 'android' ? 'Mozilla/5.0 (Linux; Android 14) Chrome/120' : 'Desktop browser',
      });
      if (standalone) Object.defineProperty(navigator, 'standalone', { value: true });
    }, { platform, standalone });
    await page.goto('/guest');
    await page.getByRole('button', { name: 'Short Break', exact: true }).click();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.fastForward('05:01');
    const suggestion = page.getByRole('region', { name: 'Keep VelvetFocus close' });
    await expect(suggestion).toHaveCount(0);
    await page.getByLabel('Task name').fill('Focus');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.clock.fastForward('25:01');
    if (platform === 'android') {
      await expect(suggestion).toContainText('Install app or Add to Home screen');
    } else {
      await expect(suggestion).toHaveCount(0);
    }
  });
}
