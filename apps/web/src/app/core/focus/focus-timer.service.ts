import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { SessionService, type SessionInput } from '../sessions/session.service';
import type { UserSummary } from '../auth/user.types';
import { AuthService } from '../auth/auth.service';
import { CompletionAlertsService } from './completion-alerts.service';

export type TimerMode = 'focus' | 'short' | 'long';

interface PendingSession {
  id: string;
  input: SessionInput;
}

interface TimerState {
  mode: TimerMode;
  remainingMs: number;
  durationMs: number;
  deadline: number | null;
  task: string;
  category: string;
  completedFocuses: number;
  pending: PendingSession | null;
}

@Injectable({ providedIn: 'root' })
export class FocusTimerService {
  private readonly sessions = inject(SessionService);
  private readonly auth = inject(AuthService);
  private readonly alerts = inject(CompletionAlertsService);
  private readonly destroyRef = inject(DestroyRef);
  private user: UserSummary | null = null;
  private ownerToken: string | null = null;
  readonly state = signal<TimerState | null>(null);
  readonly remaining = computed(() => {
    const seconds = Math.ceil((this.state()?.remainingMs ?? 0) / 1000);
    return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  });
  readonly message = signal('');
  readonly saveError = signal('');
  readonly restoreError = signal('');
  readonly saving = signal(false);

  constructor() {
    const timer = window.setInterval(() => this.tick(), 250);
    const warn = (event: BeforeUnloadEvent) => {
      const state = this.state();
      if (state?.deadline || state?.pending) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    this.destroyRef.onDestroy(() => window.clearInterval(timer));
    this.destroyRef.onDestroy(() => window.removeEventListener('beforeunload', warn));
  }

  connect(user: UserSummary): void {
    this.restoreError.set('');
    if (this.user?.id === user.id && this.ownerToken === this.auth.accessToken && this.state()) {
      this.user = user;
      this.tick();
      this.applyFreshDuration();
      return;
    }
    this.user = user;
    this.ownerToken = this.auth.accessToken;
    this.message.set('');
    this.saveError.set('');
    const saved = sessionStorage.getItem(this.key());
    let restored: TimerState | null = null;
    if (saved) {
      try {
        const value: unknown = JSON.parse(saved);
        if (isTimerState(value)) restored = value;
      } catch (error: unknown) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      if (!restored) {
        sessionStorage.removeItem(this.key());
        this.message.set('Saved timer progress could not be restored. A new timer is ready.');
      }
    }

    function isTimerState(value: unknown): value is TimerState {
      if (!value || typeof value !== 'object') return false;
      const state = value as Record<string, unknown>;
      if (
        !['focus', 'short', 'long'].includes(String(state['mode'])) ||
        typeof state['remainingMs'] !== 'number' ||
        !Number.isFinite(state['remainingMs']) ||
        state['remainingMs'] < 0 ||
        typeof state['durationMs'] !== 'number' ||
        !Number.isFinite(state['durationMs']) ||
        state['durationMs'] < 60_000 ||
        state['durationMs'] > 7_200_000 ||
        !(
          state['deadline'] === null ||
          (typeof state['deadline'] === 'number' && Number.isFinite(state['deadline']))
        ) ||
        typeof state['task'] !== 'string' ||
        state['task'].length > 100 ||
        typeof state['category'] !== 'string' ||
        !state['category'].trim() ||
        state['category'].length > 30 ||
        typeof state['completedFocuses'] !== 'number' ||
        !Number.isSafeInteger(state['completedFocuses']) ||
        state['completedFocuses'] < 0
      )
        return false;
      if (state['pending'] === null) return true;
      const pending = state['pending'];
      if (!pending || typeof pending !== 'object') return false;
      const entry = pending as Record<string, unknown>;
      const input = entry['input'];
      if (
        typeof entry['id'] !== 'string' ||
        !/^[a-f0-9]{24}$/.test(entry['id']) ||
        !input ||
        typeof input !== 'object'
      )
        return false;
      const session = input as Record<string, unknown>;
      return (
        typeof session['taskName'] === 'string' &&
        !!session['taskName'].trim() &&
        session['taskName'].length <= 100 &&
        typeof session['category'] === 'string' &&
        !!session['category'].trim() &&
        session['category'].length <= 30 &&
        typeof session['durationMinutes'] === 'number' &&
        Number.isInteger(session['durationMinutes']) &&
        session['durationMinutes'] >= 1 &&
        session['durationMinutes'] <= 120 &&
        typeof session['notes'] === 'string' &&
        session['notes'].length <= 500 &&
        typeof session['completedAt'] === 'string' &&
        !Number.isNaN(Date.parse(session['completedAt']))
      );
    }
    this.state.set(
      restored ?? {
        mode: 'focus',
        remainingMs: user.preferences.focusMinutes * 60_000,
        durationMs: user.preferences.focusMinutes * 60_000,
        deadline: null,
        task: '',
        category: user.categories[0] ?? 'General',
        completedFocuses: 0,
        pending: null,
      },
    );
    this.tick();
    this.applyFreshDuration();
    if (this.state()?.pending && !this.saving()) this.savePending();
  }

  setTask(task: string, category: string): void {
    this.update({ task, category });
  }

  clearTask(): void {
    if (!this.state() || this.state()?.deadline) return;
    this.update({ task: '' });
    this.message.set('Task cleared.');
  }

  select(mode: TimerMode): void {
    if (!this.user || !this.state()) return;
    this.update({
      mode,
      deadline: null,
      remainingMs: this.duration(mode),
      durationMs: this.duration(mode),
    });
    this.message.set(`${this.label(mode)} ready.`);
  }

  start(): void {
    const state = this.state();
    if (!state || state.deadline || state.pending) return;
    this.alerts.prepare();
    this.update({ deadline: Date.now() + state.remainingMs });
    this.message.set(`${this.label(state.mode)} started.`);
  }

  pause(): void {
    this.tick();
    const state = this.state();
    if (!state?.deadline) return;
    this.update({ remainingMs: Math.max(0, state.deadline - Date.now()), deadline: null });
    this.message.set('Timer paused.');
  }

  reset(): void {
    const state = this.state();
    if (!state) return;
    this.update({
      deadline: null,
      remainingMs: this.duration(state.mode),
      durationMs: this.duration(state.mode),
    });
    this.message.set('Timer reset.');
  }

  skip(): void {
    const state = this.state();
    if (!state) return;
    this.select(state.mode === 'focus' ? this.nextBreak(state.completedFocuses + 1) : 'focus');
    this.message.set('Timer skipped. No session was saved.');
  }

  tick(): void {
    if (this.ownerToken && this.ownerToken !== this.auth.accessToken) {
      const state = this.state();
      if (state?.deadline) {
        this.update({ remainingMs: Math.max(0, state.deadline - Date.now()), deadline: null });
      }
      this.state.set(null);
      this.user = null;
      this.ownerToken = null;
      return;
    }
    const state = this.state();
    if (!state?.deadline) return;
    const remaining = state.deadline - Date.now();
    if (remaining > 0) {
      this.state.set({ ...state, remainingMs: remaining });
      return;
    }
    const completedAt = new Date(state.deadline).toISOString();
    this.alerts.complete(state.mode);
    if (state.mode === 'focus') {
      const count = state.completedFocuses + 1;
      const mode = this.nextBreak(count);
      const bytes = crypto.getRandomValues(new Uint8Array(12));
      const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      this.update({
        mode,
        deadline: null,
        remainingMs: this.duration(mode),
        durationMs: this.duration(mode),
        completedFocuses: count,
        pending: {
          id,
          input: {
            taskName: state.task.trim(),
            category: state.category,
            durationMinutes: state.durationMs / 60_000,
            notes: '',
            completedAt,
          },
        },
      });
      this.message.set('Focus complete. Saving your session…');
      this.savePending();
    } else {
      this.update({
        mode: 'focus',
        deadline: null,
        remainingMs: this.duration('focus'),
        durationMs: this.duration('focus'),
      });
      this.message.set('Break complete. Your next focus session is ready.');
    }
  }

  savePending(): void {
    const pending = this.state()?.pending;
    if (!pending || this.saving()) return;
    const owner = this.user?.id;
    const token = this.ownerToken;
    this.saving.set(true);
    this.saveError.set('');
    this.sessions
      .createCompleted(pending.input, pending.id)
      .subscribe({
        next: () => {
          if (
            this.user?.id !== owner ||
            this.ownerToken !== token ||
            this.auth.accessToken !== token
          )
            return;
          this.update({ pending: null });
          this.message.set('Focus complete. Session saved.');
        },
        error: () => {
          if (
            this.user?.id !== owner ||
            this.ownerToken !== token ||
            this.auth.accessToken !== token
          )
            return;
          this.saveError.set('Your session could not be saved. Check your connection and retry.');
        },
        complete: () => this.saving.set(false),
      })
      .add(() => this.saving.set(false));
  }

  private duration(mode: TimerMode): number {
    const preferences = this.user!.preferences;
    return (
      (mode === 'focus'
        ? preferences.focusMinutes
        : mode === 'short'
          ? preferences.shortBreakMinutes
          : preferences.longBreakMinutes) * 60_000
    );
  }
  private applyFreshDuration(): void {
    const state = this.state();
    if (state && !state.deadline && !state.pending && state.remainingMs === state.durationMs) {
      const duration = this.duration(state.mode);
      if (duration !== state.durationMs)
        this.update({ remainingMs: duration, durationMs: duration });
    }
  }
  private nextBreak(count: number): TimerMode {
    return count % 4 === 0 ? 'long' : 'short';
  }
  private label(mode: TimerMode): string {
    return mode === 'focus' ? 'Focus' : mode === 'short' ? 'Short break' : 'Long break';
  }
  private key(): string {
    return `velvetfocus.timer.${this.user!.id}`;
  }
  private update(patch: Partial<TimerState>): void {
    const state = this.state();
    if (!state || !this.user) return;
    const next = { ...state, ...patch };
    this.state.set(next);
    sessionStorage.setItem(this.key(), JSON.stringify(next));
  }
}
