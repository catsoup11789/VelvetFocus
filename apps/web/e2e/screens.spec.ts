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

test('sign-in errors are easy to see and remain accessible', { tag: '@mobile' }, async ({ page }) => {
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
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.setViewportSize({ width: 320, height: 812 });
    await expect(alert).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectWcagAa(page);
  }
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

test('signup derives the required username without adding a prototype field', { tag: '@mobile' }, async ({ page }) => {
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
});
