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
    selectedTrack: 'midnight-study',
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
  await expect(page.getByRole('heading', { name: 'Welcome to VelvetFocus' })).toBeVisible();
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
  await expect(page.getByRole('status').filter({ hasText: 'Password recovery is unavailable' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeDisabled();
  await expectWcagAa(page);

  availability = 'enabled';
  await page.goto('/auth/login');
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeVisible();
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('button', { name: 'Send reset link' })).toBeEnabled();

  availability = 'error';
  await page.goto('/auth/forgot-password');
  await expect(page.getByRole('alert')).toContainText('Could not check password recovery availability.');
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
  await expect(page.getByText('The passwords do not match.')).toBeVisible();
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
    await expect(page.getByRole('heading', { name: 'Timer Durations' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lo-Fi Audio Defaults' })).toBeVisible();
    const hierarchy = await page.locator('.profile-form, .profile-categories, .profile-account')
      .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
    expect(hierarchy[0]).toBeLessThan(hierarchy[1]!);
    expect(hierarchy[1]).toBeLessThan(hierarchy[2]!);
    await expect(page.locator('.profile-form')).toContainText('Save your timer and audio defaults together.');
    await expect(page.locator('.profile-categories')).toContainText('saved immediately');
    await expect(page.locator('.profile-categories').locator('form')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await expectWcagAa(page);

    await page.setViewportSize({ width: 320, height: 812 });
    await expectNoHorizontalOverflow(page);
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
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.locator('app-profile').getByRole('status')).toContainText('Preferences saved.');
    expect(updatedPreferences?.focusMinutes).toBe(120);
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
