import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import axe from 'axe-core';
import { of } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import type { UserSummary } from '../core/auth/user.types';
import { ProfileComponent } from './profile.component';
import { FocusAudioService } from '../core/focus/focus-audio.service';
import { FocusTimerService } from '../core/focus/focus-timer.service';
import { signal } from '@angular/core';

const profile: UserSummary = {
  id: 'user-1',
  username: 'River',
  email: 'river@example.test',
  categories: ['Coding', 'Homework', 'Reading', 'Biology'],
  preferences: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    selectedTrack: 'chapter-by-lamplight',
    audioMode: 'focus',
    theme: 'dark',
  },
};

describe('ProfileComponent', () => {
  const authService = {
    addCategory: vi.fn((categoryName: string) =>
      of({ user: { ...profile, categories: [...profile.categories, categoryName] } }),
    ),
    deleteCategory: vi.fn((categoryName: string) =>
      of({
        user: {
          ...profile,
          categories: profile.categories.filter((category) => category !== categoryName),
        },
      }),
    ),
    getProfile: vi.fn(() => of({ user: profile })),
    currentUser: signal<UserSummary | null>(profile),
    signOut: vi.fn(),
    updatePreferences: vi.fn((preferences: UserSummary['preferences']) =>
      of({ user: { ...profile, preferences } }),
    ),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authService },
        { provide: FocusTimerService, useValue: { tick: vi.fn() } },
        { provide: FocusAudioService, useValue: {
          previewing: signal(false), previewError: signal(''), stopPreview: vi.fn(), preview: vi.fn(),
        } },
      ],
    }).compileComponents();
  });

  it('renders the task-oriented account and preference controls', async () => {
    const fixture = TestBed.createComponent(ProfileComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toContain('Profile & Preferences');
    expect(element.querySelectorAll('input[type="number"]')).toHaveLength(3);
    expect(element.querySelectorAll('input[type="radio"]')).toHaveLength(3);
    expect(element.querySelectorAll('.profile-category-chip')).toHaveLength(4);
  });

  it('has no axe WCAG A/AA violations', async () => {
    const fixture = TestBed.createComponent(ProfileComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const results = await axe.run(fixture.nativeElement, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });

    expect(results.violations).toEqual([]);
  });
});
