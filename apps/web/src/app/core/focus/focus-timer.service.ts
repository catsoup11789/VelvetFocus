import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { SessionService, type SessionInput } from '../sessions/session.service';
import type { UserSummary } from '../auth/user.types';
import { AuthService } from '../auth/auth.service';
import { CompletionAlertsService } from './completion-alerts.service';
import { ToastService } from '../../shared/toast.service';
import { Subject } from 'rxjs';
import { GuestService } from '../guest/guest.service';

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
  started: boolean;
}

@Injectable({ providedIn: 'root' })
export class FocusTimerService {
  private readonly sessions = inject(SessionService);
  private readonly auth = inject(AuthService);
  private readonly alerts = inject(CompletionAlertsService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly guest = inject(GuestService);
  private user: UserSummary | null = null;
  private ownerToken: string | null = null;
  private readonly focusStarts = new Subject<void>();
  private readonly focusCompletions = new Subject<void>();
  readonly newFocusSession = this.focusStarts.asObservable();
  readonly focusCompleted = this.focusCompletions.asObservable();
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
        if (isTimerState(value)) restored = {
          ...value,
          started: value.started ?? (!!value.deadline || value.remainingMs < value.durationMs),
        };
      } catch (error: unknown) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      if (!restored) {
        sessionStorage.removeItem(this.key());
        this.message.set('Saved timer progress could not be restored. A new timer is ready.');
      }
    }

    function isTimerState(value: unknown): value is Omit<TimerState, 'started'> & { started?: boolean } {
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
        state['completedFocuses'] < 0 ||
        (state['started'] !== undefined && typeof state['started'] !== 'boolean')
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
        started: false,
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
    this.confirm('Task cleared.', 'Your task has been cleared.');
  }

  select(mode: TimerMode, notify = true): void {
    if (!this.user || !this.state()) return;
    this.update({
      mode,
      deadline: null,
      remainingMs: this.duration(mode),
      durationMs: this.duration(mode),
      started: false,
    });
    const message = `${this.label(mode)} ready.`;
    if (notify) this.confirm(message, 'Your selected timer is ready to start.');
    else this.message.set(message);
  }

  start(): void {
    const state = this.state();
    if (!state || state.deadline || state.pending) return;
    this.alerts.prepare();
    if (state.mode === 'focus' && !state.started) this.focusStarts.next();
    this.update({ deadline: Date.now() + state.remainingMs, started: true });
    this.confirm(`${this.label(state.mode)} started.`, 'Your timer is running.');
  }

  pause(): void {
    this.tick();
    const state = this.state();
    if (!state?.deadline) return;
    this.update({ remainingMs: Math.max(0, state.deadline - Date.now()), deadline: null });
    this.confirm('Timer paused.', 'You can resume whenever you’re ready.');
  }

  reset(): void {
    const state = this.state();
    if (!state) return;
    this.update({
      deadline: null,
      remainingMs: this.duration(state.mode),
      durationMs: this.duration(state.mode),
      started: false,
    });
    this.confirm('Timer reset.', 'Your timer is back to its starting time.');
  }

  skip(): void {
    const state = this.state();
    if (!state) return;
    this.select(state.mode === 'focus' ? this.nextBreak(state.completedFocuses + 1) : 'focus', false);
    this.confirm('Timer skipped.', 'No session was saved.');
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
        started: false,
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
      this.focusCompletions.next();
    } else {
      this.update({
        mode: 'focus',
        deadline: null,
        remainingMs: this.duration('focus'),
        durationMs: this.duration('focus'),
        started: false,
      });
      this.confirm('Break complete.', 'Your next focus session is ready.');
    }
  }

  savePending(): void {
    const pending = this.state()?.pending;
    if (!pending || this.saving()) return;
    if (this.guest.active() && !this.ownerToken) {
      if (this.guest.save(pending.id, pending.input)) {
        this.update({ pending: null });
        this.saveError.set('');
        this.message.set('Focus complete. Your session is saved on this device.');
      } else {
        this.saveError.set(this.guest.error());
      }
      return;
    }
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
          this.confirm('Focus complete.', 'Session saved.');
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

  private confirm(message: string, description: string): void {
    this.message.set(`${message} ${description}`);
    this.toast.show(message, description);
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
    return this.guest.active() && !this.ownerToken
      ? 'velvetfocus.guest-timer'
      : `velvetfocus.timer.${this.user!.id}`;
  }
  private update(patch: Partial<TimerState>): void {
    const state = this.state();
    if (!state || !this.user) return;
    const next = { ...state, ...patch };
    this.state.set(next);
    sessionStorage.setItem(this.key(), JSON.stringify(next));
  }
}
