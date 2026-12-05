import { expect, test } from '@playwright/test';
import axe from 'axe-core';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
});

const profile = {
  id: 'user-1',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Homework', 'Exam Prep', 'Reading'],
  preferences: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    selectedTrack: 'chapter-by-lamplight',
    audioMode: 'focus',
  },
};

declare global {
  interface Window {
    axe: typeof axe;
  }
}

async function addAxe(page: import('@playwright/test').Page): Promise<void> {
  await page.addScriptTag({ content: axe.source });
}

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
}

async function expectBrandInkAligned(page: import('@playwright/test').Page, brandSelector: string): Promise<void> {
  const difference = await page.locator(brandSelector).evaluate(async (brand) => {
    await document.fonts.load('400 52px "TAY Milkbar"');
    const mark = brand.querySelector('[class$="__mark"]')!.getBoundingClientRect();
    const text = brand.querySelector('[class$="__word"]')!;
    const box = text.getBoundingClientRect();
    const style = getComputedStyle(text);
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const metrics = context.measureText(text.textContent!);
    const scale = box.height / parseFloat(style.lineHeight);
    const inkOffset = (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent
      - metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) * scale / 2;
    return box.top + box.height / 2 + inkOffset - (mark.top + mark.height / 2);
  });
  expect(Math.abs(difference)).toBeLessThan(2);
}

async function expectWcagAa(page: import('@playwright/test').Page): Promise<void> {
  await addAxe(page);
  const violations = await page.evaluate(async () => {
    const results = await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });
    return results.violations.map(({ id, impact, help }) => ({ id, impact, help }));
  });
  expect(violations).toEqual([]);
}

test('sign-in screen meets WCAG AA and reflows at 320px', async ({ page }) => {
  await page.goto('/auth/login');
  await expect(page.getByRole('heading', { name: 'Welcome in' })).toBeVisible();
  await expect(page.getByLabel('Email address')).toHaveAttribute('autocomplete', 'username');
  await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
  await expectNoHorizontalOverflow(page);
  await expectWcagAa(page);

  await page.setViewportSize({ width: 320, height: 812 });
  await expectNoHorizontalOverflow(page);
});

test('sign-in errors are easy to see and remain accessible', async ({ page }) => {
  await page.route('**/api/auth/login', (route) => route.fulfill({
    status: 401,
    json: { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
  }));
  await page.goto('/');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: /log\s?in/i }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('Email or password is incorrect.');
  await expect(alert).toHaveCSS('border-top-style', 'solid');
  await expect(alert).toHaveCSS('font-weight', '600');
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.setViewportSize({ width: 320, height: 812 });
    await expect(alert).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectWcagAa(page);
  }
});

test('account access navigation highlights the current page', async ({ page }) => {
  await page.goto('/auth/login');
  const nav = page.getByRole('navigation', { name: 'Account access' });
  const login = nav.getByRole('link', { name: 'Login' });
  const signup = nav.getByRole('link', { name: 'Sign Up' });
  const expectActive = async (active: typeof login, inactive: typeof login) => {
    await expect(active).toHaveAttribute('aria-current', 'page');
    await expect(inactive).not.toHaveAttribute('aria-current');
    const colors = await active.evaluate((element) => ({
      actual: getComputedStyle(element).backgroundColor,
      expected: (() => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--color-auth-selected, var(--color-surface-raised))';
        element.appendChild(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      })(),
    }));
    expect(colors.actual).toBe(colors.expected);
  };
  await expectActive(login, signup);
  await signup.click();
  await expectActive(signup, login);
  await login.click();
  await expectActive(login, signup);
});

test('brand, headings, and body use their intended fonts', async ({ page }) => {
  await page.goto('/auth/login');
  await expect(page.getByRole('heading', { name: 'Welcome in' })).toBeVisible();
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('400 16px "TAY Sundae"'),
      document.fonts.load('400 16px "TAY Milkbar"'),
    ]);
  });
  expect(await page.evaluate(() => document.fonts.check('400 16px "TAY Sundae"'))).toBe(true);
  expect(await page.evaluate(() => document.fonts.check('400 16px "TAY Milkbar"'))).toBe(true);
  await expect(page.locator('.auth-brand')).toHaveCSS('font-family', /TAY Milkbar/);
  await expect(page.getByRole('link', { name: 'VelvetFocus' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'VelvetFocus' })).toHaveAttribute('href', '/auth/login');
  await expect(page.locator('.auth-brand__wordmark > *')).toHaveClass([
    'auth-brand__word', 'auth-brand__mark', 'auth-brand__word',
  ]);
  await expect(page.locator('h1')).toHaveCSS('font-family', /TAY Sundae/);
  await expectBrandInkAligned(page, '.auth-brand');
  const brandSize = await page.locator('.auth-brand').evaluate((brand) => parseFloat(getComputedStyle(brand).fontSize));
  await expect(page.locator('.auth-subheading')).toHaveCSS('font-family', /Work Sans/);
  await expect(page.locator('body')).toHaveCSS('font-size', '19.36px');
  const headingSize = await page.locator('h1').evaluate((heading) => parseFloat(getComputedStyle(heading).fontSize));
  if (page.viewportSize()!.width > 719) expect(brandSize).toBeGreaterThan(headingSize);
  expect(headingSize).toBeCloseTo(page.viewportSize()!.width <= 719 ? 37.63584 : 39.02976, 2);
  await expect(page.locator('h1')).toHaveCSS('text-transform', 'lowercase');
  await expect(page.locator('head link[href*="fonts.googleapis.com/css2"]')).toHaveAttribute(
    'href',
    /family=Work\+Sans/,
  );
});

test('password recovery reflects SMTP availability and reports check failures', async ({ page }) => {
  let availability: 'disabled' | 'enabled' | 'error' = 'disabled';
  await page.route('**/api/auth/password-recovery', (route) =>
    availability === 'error'
      ? route.fulfill({ status: 503, json: { error: 'unavailable' } })
      : route.fulfill({ json: { available: availability === 'enabled' } }),
  );
  await page.goto('/auth/login');
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveCount(0);
  await page.goto('/auth/forgot-password');
  await expect(page.getByRole('status').filter({ hasText: 'Password recovery isn’t available right now' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeDisabled();
  await expectWcagAa(page);

  availability = 'enabled';
  await page.goto('/auth/login');
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeVisible();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeEnabled();

  availability = 'error';
  await page.goto('/auth/forgot-password');
  await expect(page.getByRole('alert')).toContainText('We couldn’t check if password recovery is available.');
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeDisabled();
  availability = 'enabled';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const authScreen of [
  { path: '/auth/signup', title: 'Find your focus' },
  { path: '/auth/forgot-password', title: 'Forgot your password?' },
  { path: '/auth/reset-sent', title: 'Check your inbox' },
  { path: '/auth/reset-password?token=browser-test-token', title: 'Choose a new password' },
]) {
  test(`${authScreen.path} meets WCAG AA and reflows at 320px`, async ({ page }) => {
    await page.goto(authScreen.path);
    await expect(page.getByRole('heading', { name: authScreen.title })).toBeVisible();
    if (authScreen.path === '/auth/signup') {
      await expect(page.getByLabel('Email address')).toHaveAttribute('autocomplete', 'username');
      await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute(
        'autocomplete',
        'new-password',
      );
    }
    if (authScreen.path === '/auth/forgot-password') {
      const email = page.getByLabel('Email address');
      await expect(email).toHaveAttribute('type', 'email');
      await expect(email).toHaveAttribute('name', 'username');
      await expect(email).toHaveAttribute('autocomplete', 'username');
    }
    await expectNoHorizontalOverflow(page);
    await expectWcagAa(page);

    await page.setViewportSize({ width: 375, height: 812 });
    await expectNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 768, height: 1024 });
    await expectNoHorizontalOverflow(page);
    await page.setViewportSize({ width: 320, height: 812 });
    await expectNoHorizontalOverflow(page);
  });
}

test('forgot-password sends the entered email and confirms without exposing account existence', async ({
  page,
}) => {
  await page.route('**/api/auth/password-reset-requests', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ email: 'river@example.test' });
    return route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({
        message: 'If an account exists for that email address, a reset link will be sent.',
      }),
    });
  });

  await page.goto('/auth/forgot-password');
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByRole('button', { name: 'Send reset link' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await expect(page.getByText('river@example.test')).toHaveCount(0);
  await expectWcagAa(page);
});

test('reset-password validates confirmation and submits a matching password', async ({ page }) => {
  let submittedBody: Record<string, string> | undefined;
  await page.route('**/api/auth/password-resets', async (route) => {
    submittedBody = route.request().postDataJSON() as Record<string, string>;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Your password has been reset.' }),
    });
  });

  await page.goto('/auth/reset-password?token=browser-test-token');
  await page.getByLabel('New password', { exact: true }).fill('new-password-123');
  await page.getByLabel('Confirm new password', { exact: true }).fill('does-not-match');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText('Those passwords don’t match yet. Try again.')).toBeVisible();
  expect(submittedBody).toBeUndefined();

  await page.getByLabel('Confirm new password', { exact: true }).fill('new-password-123');
  await page.getByRole('button', { name: 'Reset password' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
  expect(submittedBody).toEqual({
    token: 'browser-test-token',
    password: 'new-password-123',
  });
  await expectWcagAa(page);
});

test('signup derives the required username without adding a prototype field', async ({ page }) => {
  const registeredUser = { ...profile, username: 'river' };
  await page.route('**/api/auth/register', (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'browser-test-token', user: registeredUser }),
    }),
  );
  await page.route('**/api/users/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: registeredUser }),
    }),
  );

  const registration = page.waitForRequest('**/api/auth/register');
  await page.goto('/auth/signup');
  await page.getByLabel('Email address').fill('river@example.test');
  const password = page.getByRole('textbox', { name: 'Password' });
  await password.fill('a-test-password');
  await password.press('Enter');
  const request = await registration;
  expect(request.postDataJSON()).toEqual({
    email: 'river@example.test',
    password: 'a-test-password',
    username: 'river',
  });
  await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
});

test('signup lets users select multiple optional uses for their starter categories', async ({ page }) => {
  const registeredUser = { ...profile, categories: ['Projects', 'Meetings', 'Admin', 'Home', 'Hobbies', 'Wellness'] };
  await page.route('**/api/auth/register', (route) =>
    route.fulfill({ status: 201, json: { token: 'browser-test-token', user: registeredUser } }),
  );
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user: registeredUser } }));
  await page.goto('/auth/signup');
  const choices = page.getByRole('group', { name: /what will you use velvetfocus for/i });
  for (const name of ['Work', 'School', 'Personal']) {
    await expect(choices.getByRole('checkbox', { name })).not.toBeChecked();
  }
  await choices.getByRole('checkbox', { name: 'Work' }).check();
  await choices.getByRole('checkbox', { name: 'Personal' }).check();
  await page.getByLabel('Email address').fill('river@example.test');
  await page.getByRole('textbox', { name: 'Password' }).fill('a-test-password');
  const registration = page.waitForRequest('**/api/auth/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  expect((await registration).postDataJSON()).toEqual({
    email: 'river@example.test', password: 'a-test-password', username: 'river', uses: ['work', 'personal'],
  });
  await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
  for (const category of registeredUser.categories) {
    await expect(page.getByRole('list', { name: 'Saved categories' })).toContainText(category);
  }
});

test.describe('profile and preferences', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('velvetfocus.access-token', 'browser-test-token');
    });
    await page.route('**/api/users/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: profile }),
      }),
    );
    await page.goto('/preferences');
    await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
  });

  test('matches the prototype screen structure, reflows at 320px, and meets WCAG AA', async ({
    page,
  }) => {
    await expect(page.locator('.site-brand')).toHaveCSS('font-family', /TAY Milkbar/);
    await expect(page.getByRole('heading', { name: 'Timer Durations' })).toHaveCSS('font-family', /Work Sans/);
    await expect(page.getByRole('heading', { name: 'Timer Durations' })).toHaveCSS('font-size', '21.12px');
    await expect(page.getByRole('heading', { name: 'Timer Durations' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lo-Fi Audio Defaults' })).toBeVisible();
    const hierarchy = await page.locator('.profile-form, .profile-categories, .profile-account')
      .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
    expect(hierarchy[0]).toBeLessThan(hierarchy[1]!);
    expect(hierarchy[1]).toBeLessThan(hierarchy[2]!);
    await expect(page.locator('.profile-form')).toContainText('Save your timer, audio, and appearance defaults together.');
    await expect(page.locator('.profile-categories')).toContainText('saved right away');
    await expect(page.locator('.profile-categories').locator('form')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await expectWcagAa(page);

    await page.setViewportSize({ width: 320, height: 812 });
    await expectNoHorizontalOverflow(page);
    const header = await page.locator('.site-header__inner').evaluate((element) => {
      const brand = element.querySelector('.site-brand')!.getBoundingClientRect();
      const mark = element.querySelector('.site-brand__mark')!.getBoundingClientRect();
      const text = element.querySelector('.site-brand__word')!.getBoundingClientRect();
      const nav = element.querySelector('.site-nav')!.getBoundingClientRect();
      return { brandBottom: brand.bottom, navTop: nav.top, markCenter: mark.top + mark.height / 2, textCenter: text.top + text.height / 2 };
    });
    expect(header.brandBottom).toBeLessThanOrEqual(header.navTop);
    await expectBrandInkAligned(page, '.site-brand');
    await expect(page.getByRole('link', { name: 'VelvetFocus' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'VelvetFocus' })).toHaveAttribute('href', '/focus');
    await expect(page.locator('.site-brand__wordmark > *')).toHaveClass([
      'site-brand__word', 'site-brand__mark', 'site-brand__word',
    ]);
  });

  test('preferences use the shared page width and a clearly grouped save action', async ({ page }) => {
    const form = page.locator('.profile-form');
    const save = page.getByRole('button', { name: 'Save Preferences' });
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const dimensions = await page.locator('.profile-main').evaluate((element) => ({
        width: element.getBoundingClientRect().width,
        available: element.parentElement!.getBoundingClientRect().width,
      }));
      expect(dimensions.width).toBe(Math.min(dimensions.available - 32, 1280));
      await expectNoHorizontalOverflow(page);
    }
    for (const name of ['Timer Durations', 'Lo-Fi Audio Defaults', 'Timer completion alerts', 'Categories', 'Account Info']) {
      await expect(page.getByRole('heading', { name }).locator('svg[aria-hidden="true"]')).toHaveCount(1);
    }
    await expect(form.getByText('Save your timer, audio, and appearance defaults to use them across devices.')).toBeVisible();
    const copy = form.locator('.profile-save-row > p');
    await page.evaluate(() => document.fonts.ready);
    const copyBounds = await copy.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].length;
    });
    expect(copyBounds).toBe(1);
    await expect(form.getByRole('button', { name: 'Save Preferences' })).toBeVisible();
    expect(await save.evaluate((button) => !!button.closest('form')?.contains(document.querySelector('.profile-categories')))).toBe(false);
    await expect(page.locator('.completion-settings')).toContainText('changes save right away');
    await expect(page.locator('.profile-categories')).toContainText('saved right away');
  });

  test('brand is larger than the page heading and shrinks on scroll', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const brand = page.locator('.site-brand');
    const text = brand.locator('.site-brand__wordmark');
    const width = () => text.evaluate((element) => element.getBoundingClientRect().width);
    const initialWidth = await width();
    const initialSize = await brand.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const headingSize = await page.locator('h1').evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const headerHeight = await page.locator('.site-header').evaluate((element) => element.getBoundingClientRect().height);
    if (page.viewportSize()!.width > 719) expect(initialSize).toBeGreaterThan(headingSize);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect(page.locator('.site-header')).toHaveClass(/site-header--compact/);
    await expect.poll(width).toBeLessThan(initialWidth * 0.7);
    await expectBrandInkAligned(page, '.site-brand');
    expect(await page.locator('.site-header').evaluate((element) => element.getBoundingClientRect().height)).toBeCloseTo(headerHeight, 1);
    await page.evaluate(() => window.scrollTo(0, 75));
    await expect(page.locator('.site-header')).toHaveClass(/site-header--compact/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.site-header')).not.toHaveClass(/site-header--compact/);
    await expect.poll(width).toBeCloseTo(initialWidth, 1);
  });

  test('brand transition keeps the header stable during scrolling', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const header = page.locator('.site-header');
    const text = page.locator('.site-brand__wordmark');
    const measurements = await page.evaluate(async () => {
      const header = document.querySelector('.site-header')!;
      const text = document.querySelector('.site-brand__wordmark')!;
      const initialHeight = header.getBoundingClientRect().height;
      const initialWidth = text.getBoundingClientRect().width;
      window.scrollTo(0, 120);
      const samples: Array<{ height: number; width: number; y: number; compact: boolean }> = [];
      await new Promise<void>((resolve) => {
        const start = performance.now();
        const sample = () => {
          samples.push({
            height: header.getBoundingClientRect().height,
            width: text.getBoundingClientRect().width,
            y: window.scrollY,
            compact: header.classList.contains('site-header--compact'),
          });
          if (performance.now() - start < 350) requestAnimationFrame(sample);
          else resolve();
        };
        requestAnimationFrame(sample);
      });
      return { initialHeight, initialWidth, samples };
    });
    await expect(header).toHaveClass(/site-header--compact/);
    await expect(text).toHaveCSS('transition-property', 'transform');
    expect(measurements.samples.every((sample) => Math.abs(sample.height - measurements.initialHeight) < 1)).toBe(true);
    expect(measurements.samples.every((sample) => sample.y === 120)).toBe(true);
    expect(measurements.samples.at(-1)!.width).toBeLessThan(measurements.initialWidth * 0.7);
    expect(measurements.samples.filter((sample) => sample.compact).length).toBeGreaterThan(1);
  });

  test('supports category entry by Enter without submitting preferences', async ({ page }) => {
    const updatedProfile = {
      ...profile,
      categories: [...profile.categories, 'Psych'],
    };
    let preferenceUpdates = 0;
    await page.route('**/api/user/categories', (route) =>
      route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ user: updatedProfile }),
      }),
    );
    await page.route('**/api/users/preferences', (route) => {
      preferenceUpdates += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: profile }),
      });
    });

    await page.getByLabel('Focus Minutes').fill('40');
    const categoryInput = page.getByLabel('New tag');
    await categoryInput.fill('Psych');
    await categoryInput.press('Enter');
    await expect(page.getByText('Psych', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Focus Minutes')).toHaveValue('40');
    expect(preferenceUpdates).toBe(0);
  });

  test('validates preference limits and confirms a successful save', async ({ page }) => {
    let updatedPreferences: typeof profile.preferences | undefined;
    await page.route('**/api/users/preferences', async (route) => {
      updatedPreferences = route.request().postDataJSON() as typeof profile.preferences;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { ...profile, preferences: updatedPreferences },
        }),
      });
    });

    const focusMinutes = page.getByLabel('Focus Minutes');
    await focusMinutes.fill('121');
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.getByText('Use 120 minutes or less.')).toBeVisible();
    await expect(focusMinutes).toHaveAttribute('aria-invalid', 'true');

    await focusMinutes.fill('120');
    await page.getByRole('combobox', { name: 'Default track' }).click();
    await page.getByRole('option', { name: 'Moonlit Moss' }).click();
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.locator('app-toast').getByRole('status')).toContainText('Preferences saved');
    await expect(page.locator('app-toast').getByRole('status')).toContainText('Your changes have been saved.');
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(page.locator('app-toast .toast')).toHaveCount(0);
    expect(updatedPreferences?.focusMinutes).toBe(120);
    expect(updatedPreferences?.selectedTrack).toBe('moonlit-moss');
  });

  test('random is selectable as the default without attempting a preview', async ({ page }) => {
    let updatedTrack = '';
    await page.route('**/api/users/preferences', async (route) => {
      const preferences = route.request().postDataJSON() as typeof profile.preferences;
      updatedTrack = preferences.selectedTrack;
      return route.fulfill({ json: { user: { ...profile, preferences } } });
    });
    const track = page.getByRole('combobox', { name: 'Default track' });
    await track.click();
    await page.getByRole('option', { name: 'Random track' }).click();
    await expect(page.getByRole('button', { name: 'Preview track' })).toBeDisabled();
    await expect(page.getByText('We’ll pick a track when each focus session starts. Choose a track to hear a preview.')).toBeVisible();
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.locator('app-toast').getByRole('status')).toContainText('Preferences saved');
    expect(updatedTrack).toBe('random');
  });

  test('confirms category removal and moves keyboard focus to the next task', async ({ page }) => {
    await page.route('**/api/user/categories/Reading', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            ...profile,
            categories: profile.categories.filter((category) => category !== 'Reading'),
          },
        }),
      }),
    );
    await page.getByRole('button', { name: 'Remove Reading category' }).click();
    const confirmation = page.getByRole('alertdialog', { name: 'Remove category?' });
    await expect(confirmation).toContainText('Existing sessions won’t be deleted.');
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Remove Reading category' })).toBeFocused();
    await page.getByRole('button', { name: 'Remove Reading category' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove category' }).click();
    await expect(page.getByRole('button', { name: 'Remove Reading category' })).toHaveCount(0);
    await expect(page.getByLabel('New tag')).toBeFocused();
  });

  test('shows a retryable load failure and recovers without discarding the page', async ({
    page,
  }) => {
    await page.goto('/auth/login');
    let attempts = 0;
    await page.route('**/api/users/me', (route) => {
      attempts += 1;
      return route.fulfill(
        attempts === 1
          ? {
              status: 503,
              contentType: 'application/json',
              body: JSON.stringify({
                error: { code: 'UNAVAILABLE', message: 'Profile service is unavailable.' },
              }),
            }
          : {
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ user: profile }),
            },
      );
    });
    await page.goto('/preferences');
    await expect(page.getByRole('heading', { name: 'Your profile didn’t load.' })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Profile & Preferences' })).toBeVisible();
    expect(attempts).toBe(2);
  });
});
