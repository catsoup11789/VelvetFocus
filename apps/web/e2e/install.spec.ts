import { expect, test } from '@playwright/test';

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
  await expect(page.getByRole('heading', { name: 'Welcome to VelvetFocus' })).toBeVisible();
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
