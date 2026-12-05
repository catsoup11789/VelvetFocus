import { expect, test } from '@playwright/test';

const user = {
  id: 'release-user', username: 'River', email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, selectedTrack: 'chapter-by-lamplight', audioMode: 'mute' },
};

for (const path of ['/auth/login', '/auth/signup', '/auth/forgot-password', '/auth/reset-sent', '/auth/reset-password?token=test-token', '/auth/reset-complete', '/preferences', '/focus', '/history', '/stats']) {
  test(`${path} reflows with enlarged text and increased spacing`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 640, height: 900 });
    await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'test-token'));
    await page.route('**/api/auth/password-recovery', (route) => route.fulfill({ json: { available: true } }));
    await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
    await page.route('**/api/sessions**', (route) => route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
    await page.route('**/api/analytics/summary**', (route) => route.fulfill({ json: { totalMinutes: 0, sessionCount: 0, daily: [], categories: [], streak: 0, streakAsOf: '2026-03-08' } }));
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await page.addStyleTag({ content: `
      html { zoom: 2; }
      * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
      p { margin-bottom: 2em !important; }
    ` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.matches(':focus-visible'))).toBe(true);
  });
}
