import { expect, test, type Page } from '@playwright/test';

const user = {
  id: 'focus-user',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Reading'],
  preferences: {
    focusMinutes: 1,
    shortBreakMinutes: 2,
    longBreakMinutes: 3,
    selectedTrack: 'chapter-by-lamplight',
    audioMode: 'mute',
  },
};

async function mockFocus(page: Page): Promise<void> {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await mockEmptySessions(page);
}

async function mockEmptySessions(page: Page): Promise<void> {
  await page.route('**/api/sessions**', (route) => route.fulfill({
    json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
  }));
}

async function mockSuccessfulSessionSave(page: Page): Promise<void> {
  await page.route('**/api/sessions**', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { session: {} } })
    : route.fulfill({ json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] } }));
}

async function captureFocusAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement) {
        (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio = this;
      }
      return play.call(this);
    };
  });
}

test('focus timer pauses, resumes, completes and retries saving without losing the session', { tag: '@mobile' }, async ({
  page,
}) => {
  let attempts = 0;
  const savedBodies: Array<{
    completionId: string;
    taskName: string;
    durationMinutes: number;
    isManual: boolean;
  }> = [];
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', async (route) => {
    if (route.request().method() === 'POST') {
      savedBodies.push(route.request().postDataJSON());
      attempts++;
      await route.fulfill(
        attempts === 1
          ? { status: 503, json: { error: { message: 'Unavailable' } } }
          : { status: 201, json: { session: { ...savedBodies[1], id: 'saved' } } },
      );
    } else {
      await route.fulfill({
        json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
      });
    }
  });
  await page.goto('/focus');
  await expect(page.getByText('01:00')).toBeVisible();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByText('Enter a task name.')).toBeVisible();
  await page.getByLabel('Task name').fill('Write tests');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:20');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByText('00:40')).toBeVisible();
  await page.clock.fastForward('00:30');
  await expect(page.getByText('00:40')).toBeVisible();
  await page.getByRole('button', { name: /start/i }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await page.clock.fastForward('00:41');
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await expect(page.getByText('02:00')).toBeVisible();
  await page.getByRole('button', { name: 'Retry save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session saved' })).toBeVisible();
  expect(savedBodies).toHaveLength(2);
  expect(savedBodies[0]).toMatchObject({
    taskName: 'Write tests',
    durationMinutes: 1,
    isManual: false,
  });
  expect(savedBodies[1]?.completionId).toBe(savedBodies[0]?.completionId);
});

test('timer ring tracks elapsed progress, pause, reset, and timer changes', { tag: '@mobile' }, async ({ page }) => {
  await page.clock.install();
  await mockFocus(page);
  await page.goto('/focus');
  const ring = page.locator('.timer-circle');
  const progress = () => ring.evaluate((el) => Number.parseFloat(el.style.getPropertyValue('--timer-progress')));
  await expect.poll(progress).toBe(0);
  await page.getByLabel('Task name').fill('Progress');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:15');
  await expect.poll(progress).toBeCloseTo(25, 0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.clock.fastForward('00:10');
  await expect.poll(progress).toBeCloseTo(25, 0);
  await page.reload();
  await expect.poll(progress).toBeCloseTo(25, 0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset timer' }).click();
  await expect.poll(progress).toBe(0);
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await expect(ring).toHaveClass(/timer-circle--break/);
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('01:00');
  await expect.poll(progress).toBeCloseTo(50, 0);
  await page.clock.fastForward('01:01');
  await expect(ring).not.toHaveClass(/timer-circle--break/);
  await expect.poll(progress).toBe(0);
});

test('iPhone audio uses device volume and continues across navigation', { tag: '@mobile-only' }, async ({ page }) => {
  await captureFocusAudio(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Safari/605.1' });
  });
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Music through navigation');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  const player = () => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { paused: audio.paused, volume: audio.volume };
  });
  await expect.poll(player).toEqual({ paused: false, volume: 1 });
  await page.getByRole('link', { name: /view session history/i }).click();
  await expect.poll(player).toEqual({ paused: false, volume: 1 });
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.getByText('Use your device’s volume buttons to adjust the music.')).toBeVisible();
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await expect.poll(player).toEqual({ paused: true, volume: 1 });
});

test('audio follows the selected timer mode and can be muted', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) =>
    route.fulfill({
      json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
    }),
  );
  await mockEmptySessions(page);
  await page.goto('/focus');
  await expect(page.getByRole('button', { name: 'Start', exact: true }).locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Play audio' }).locator('svg[aria-hidden="true"] path')).toHaveAttribute('d', 'M7 3v18l14-9z');
  await page.getByLabel('Task name').fill('Listen and focus');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause audio' }).locator('svg[aria-hidden="true"] path')).toHaveAttribute('d', 'M6 4h4v16H6zM14 4h4v16h-4z');
  await page.getByRole('button', { name: 'During Breaks' }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Short Break', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Switch timer' }).click();
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Muted', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeDisabled();
});

test('media timeline follows focus progress without seeking the timer or audio', async ({ page }) => {
  await page.clock.install();
  await captureFocusAudio(page);
  await page.addInitScript(() => {
    const state = window as Window & {
      mediaPosition?: MediaPositionState;
      mediaActions?: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>;
    };
    state.mediaActions = {};
    navigator.mediaSession.setPositionState = (position) => { state.mediaPosition = position; };
    navigator.mediaSession.setActionHandler = (action, handler) => { state.mediaActions![action] = handler; };
  });
  await page.route('**/api/users/me', (route) =>
    route.fulfill({ json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } } }),
  );
  await mockSuccessfulSessionSave(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Focus progress');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition?.duration,
  )).toBe(60);
  await page.clock.fastForward('00:10');
  const seek = await page.evaluate(() => {
    const state = window as Window & {
      focusAudio?: HTMLAudioElement;
      mediaActions?: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>;
      mediaPosition?: MediaPositionState;
    };
    const before = state.focusAudio!.currentTime;
    state.mediaActions!.seekto!({ action: 'seekto', seekTime: 45 });
    return { before, after: state.focusAudio!.currentTime, position: state.mediaPosition };
  });
  expect(seek.after).toBe(seek.before);
  expect(seek.position?.position).toBeCloseTo(10, 0);
  await expect(page).toHaveTitle('00:50 · Focus | VelvetFocus');
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition,
  )).toBeUndefined();
  await page.clock.fastForward('00:05');
  await page.getByRole('button', { name: 'Play audio' }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition?.position,
  )).toBeCloseTo(15, 0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition,
  )).toBeUndefined();
  expect(await page.evaluate(() =>
    (window as Window & { mediaActions?: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>> })
      .mediaActions?.seekto,
  )).toBeNull();
  const pausedPosition = await page.evaluate(() => {
    const saved = sessionStorage.getItem('velvetfocus.timer.focus-user');
    if (!saved) throw new Error('Saved focus timer not found.');
    return 60 - JSON.parse(saved).remainingMs / 1000;
  });
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition?.position,
  )).toBeCloseTo(pausedPosition, 0);
  await page.clock.fastForward('00:51');
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { mediaPosition?: MediaPositionState }).mediaPosition,
  )).toBeUndefined();
});

test('selected music plays and switches without restarting the timer', { tag: '@mobile' }, async ({ page }) => {
  await captureFocusAudio(page);
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus', selectedTrack: 'moonlit-moss' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  const selector = page.getByRole('combobox', { name: 'Lo-fi radio' });
  await expect(selector).toContainText('Moonlit Moss');
  await page.getByLabel('Task name').fill('Listen to music');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { path: new URL(audio.src).pathname, playing: !audio.paused, duration: audio.duration };
  })).toMatchObject({ path: '/audio/moonlit-moss.mp3', playing: true, duration: expect.any(Number) });
  await selector.click();
  await expect(page.getByRole('option')).toHaveCount(20);
  await page.getByRole('option', { name: 'Chapter By Lamplight' }).click();
  await expect(selector).toContainText('Chapter By Lamplight');
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { path: new URL(audio.src).pathname, playing: !audio.paused, loop: audio.loop };
  })).toEqual({ path: '/audio/chapter-by-lamplight.mp3', playing: true, loop: true });
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await selector.click();
  await page.getByRole('option', { name: 'Rain Off the Neon Signs' }).click();
  await expect(page.getByRole('button', { name: 'Play audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Play audio' }).click();
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return audio && { path: new URL(audio.src).pathname, playing: !audio.paused };
  })).toEqual({ path: '/audio/rain-off-the-neon-signs.mp3', playing: true });
});

test('preferences preview pauses and resumes focus music without changing its track', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('velvetfocus.access-token', 'focus-token');
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement) {
        const state = window as Window & { audioPlayers?: HTMLAudioElement[] };
        state.audioPlayers ??= [];
        if (!state.audioPlayers.includes(this)) state.audioPlayers.push(this);
      }
      return play.call(this);
    };
  });
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Focus with a preview');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  const select = page.getByRole('combobox', { name: 'Default track' });
  await select.click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  const players = () => page.evaluate(() =>
    ((window as Window & { audioPlayers?: HTMLAudioElement[] }).audioPlayers ?? [])
      .map((audio) => ({ path: new URL(audio.src).pathname, paused: audio.paused })),
  );
  await page.getByRole('button', { name: 'Preview track' }).click();
  await expect(page.getByRole('button', { name: 'Stop preview' })).toBeVisible();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: true },
    { path: '/audio/moonlit-moss.mp3', paused: false },
  ]);
  await page.getByRole('button', { name: 'Stop preview' }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: false },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await page.getByRole('button', { name: 'Preview track' }).click();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: false },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await page.getByRole('link', { name: 'Preferences', exact: true }).click();
  await select.click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  await page.getByRole('button', { name: 'Preview track' }).click();
  await select.click();
  await page.getByRole('option', { name: 'Almost Floating' }).click();
  await expect(page.getByRole('button', { name: 'Preview track' })).toBeVisible();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: false },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await select.click();
  await page.getByRole('option', { name: 'Moonlit Moss' }).click();
  await page.getByRole('button', { name: 'Preview track' }).click();
  await page.getByRole('complementary', { name: 'Current timer' }).getByRole('button', { name: 'Pause', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Stop preview' }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: true },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await page.getByRole('button', { name: 'Preview track' }).click();
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect.poll(players).toEqual([
    { path: '/audio/chapter-by-lamplight.mp3', paused: true },
    { path: '/audio/moonlit-moss.mp3', paused: true },
  ]);
  await expect(page.getByRole('combobox', { name: 'Lo-fi radio' })).toContainText('Chapter By Lamplight');
});

test('selected audio loops without stopping a running focus timer', async ({ page }) => {
  await captureFocusAudio(page);
  await page.route('**/api/users/me', (route) => route.fulfill({
    json: { user: { ...user, preferences: { ...user.preferences, audioMode: 'focus' } } },
  }));
  await mockEmptySessions(page);
  await page.goto('/focus');
  await page.getByLabel('Task name').fill('Listen to the loop');
  await page.getByRole('button', { name: /start/i }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio?.duration ?? 0,
  )).toBeGreaterThan(0);
  await page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    if (!audio) throw new Error('Focus audio player not found.');
    audio.currentTime = audio.duration - 0.25;
  });
  await expect.poll(() => page.evaluate(() => {
    const audio = (window as Window & { focusAudio?: HTMLAudioElement }).focusAudio;
    return !!audio && !audio.paused && audio.currentTime < 2;
  })).toBe(true);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('timer continues across app navigation and skips do not save sessions', async ({ page }) => {
  let posts = 0;
  await page.clock.install();
  await page.addInitScript(() => sessionStorage.setItem('velvetfocus.access-token', 'focus-token'));
  await page.route('**/api/users/me', (route) => route.fulfill({ json: { user } }));
  await page.route('**/api/sessions**', (route) => {
    if (route.request().method() === 'POST') posts++;
    return route.fulfill({
      json: { sessions: [], total: 0, totalMinutes: 0, page: 1, limit: 8, categories: [] },
    });
  });
  await page.goto('/focus');
  const skipToBreak = page.getByRole('button', { name: /skip to break/i });
  await expect(skipToBreak).toHaveAccessibleDescription('Skip to the short break without saving this focus session. The next timer won’t start automatically.');
  await page.getByLabel('Task name').fill('Navigation test');
  await page.getByRole('button', { name: /start/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: /view session history/i }).click();
  await page.clock.fastForward('00:10');
  await page.getByRole('link', { name: 'Focus', exact: true }).click();
  await expect(page.getByText('00:40')).toBeVisible();
  await skipToBreak.click();
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toContainText('this focus session won’t be saved');
  await confirmation.getByRole('button', { name: 'Skip timer' }).click();
  await expect(page.getByText('02:00')).toBeVisible();
  await expect(page.getByRole('button', { name: /start/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /skip to focus/i }))
    .toHaveAccessibleDescription('Skip this break and move to focus. The next timer won’t start automatically.');
  expect(posts).toBe(0);
});
