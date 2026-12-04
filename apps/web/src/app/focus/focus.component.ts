import { DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import type { AudioMode, UserSummary } from '../core/auth/user.types';
import { FocusTimerService, type TimerMode } from '../core/focus/focus-timer.service';
import { SessionService, type SessionPage } from '../core/sessions/session.service';
import { SiteHeaderComponent } from '../shared/site-header.component';

@Component({
  selector: 'app-focus',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, SiteHeaderComponent],
  templateUrl: './focus.html',
  styleUrl: './focus.css',
})
export class FocusComponent {
  private readonly auth = inject(AuthService);
  private readonly sessions = inject(SessionService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  readonly timer = inject(FocusTimerService);
  readonly audio = viewChild<ElementRef<HTMLAudioElement>>('audio');
  readonly user = signal<UserSummary | null>(null);
  readonly today = signal<SessionPage | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly todayError = signal('');
  readonly categoryError = signal('');
  readonly addingCategory = signal(false);
  readonly submitted = signal(false);
  readonly audioMode = signal<AudioMode>('focus');
  readonly audioError = signal('');
  readonly playing = signal(false);
  readonly volume = signal(65);
  readonly now = new Date();
  readonly taskForm = this.fb.nonNullable.group({
    task: ['', [Validators.required, Validators.maxLength(100)]],
    category: ['General', Validators.required],
    newCategory: ['', Validators.maxLength(30)],
  });
  readonly remaining = computed(() => {
    const seconds = Math.ceil((this.timer.state()?.remainingMs ?? 0) / 1000);
    return `${Math.floor(seconds / 60)
      .toString()
      .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  });
  private readonly audioSituation = computed(() => {
    const state = this.timer.state();
    return `${state?.mode ?? ''}:${!!state?.deadline}:${this.audioMode()}`;
  });
  private lastAudioSituation = '';

  constructor() {
    effect(() => {
      const situation = this.audioSituation();
      if (situation === this.lastAudioSituation) return;
      const audio = this.audio()?.nativeElement;
      if (!audio) return;
      this.lastAudioSituation = situation;
      const state = this.timer.state();
      const shouldPlay =
        !!state?.deadline &&
        this.audioMode() !== 'mute' &&
        (this.audioMode() === 'focus' ? state.mode === 'focus' : state.mode !== 'focus');
      if (shouldPlay) void this.playAudio();
      else audio.pause();
    });
    effect(() => {
      if (this.timer.message() === 'Focus complete. Session saved.') this.loadToday();
    });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.auth
      .getProfile()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
          this.audioMode.set(user.preferences.audioMode);
          this.timer.connect(user);
          const state = this.timer.state()!;
          this.taskForm.patchValue({ task: state.task, category: state.category });
          this.loadToday();
        },
        error: (error: unknown) =>
          this.error.set(
            apiErrorMessage(error, 'We couldn’t load your focus settings. Try again.'),
          ),
      });
  }

  loadToday(): void {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    this.todayError.set('');
    this.sessions
      .list({ q: '', category: '', from: start.toISOString(), to: end.toISOString(), page: 1 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => this.today.set(page),
        error: (error: unknown) =>
          this.todayError.set(apiErrorMessage(error, 'Today’s sessions could not be loaded.')),
      });
  }

  start(): void {
    if (this.timer.state()?.mode === 'focus') {
      this.submitted.set(true);
      const { task, category } = this.taskForm.getRawValue();
      if (!task.trim()) this.taskForm.controls.task.setErrors({ required: true });
      if (this.taskForm.controls.task.invalid || this.taskForm.controls.category.invalid) {
        this.taskForm.controls.task.markAsTouched();
        return;
      }
      this.timer.setTask(task.trim(), category);
    }
    this.timer.start();
  }

  selectMode(mode: TimerMode): void {
    const state = this.timer.state();
    if (
      state &&
      (state.deadline || state.remainingMs < state.durationMs) &&
      !window.confirm('Switch timers? Current progress will be lost.')
    )
      return;
    this.timer.select(mode);
  }
  reset(): void {
    const state = this.timer.state();
    if (
      state &&
      (state.deadline || state.remainingMs < state.durationMs) &&
      !window.confirm('Reset this timer? Current progress will be lost.')
    )
      return;
    this.timer.reset();
  }
  skip(): void {
    const state = this.timer.state();
    if (
      state &&
      (state.deadline || state.remainingMs < state.durationMs) &&
      !window.confirm('Skip this timer? Current progress will be lost.')
    )
      return;
    this.timer.skip();
  }
  addCategory(): void {
    const categoryName = this.taskForm.controls.newCategory.value.trim();
    if (!categoryName || this.taskForm.controls.newCategory.invalid) {
      this.categoryError.set('Enter a category name of up to 30 characters.');
      return;
    }
    this.categoryError.set('');
    this.addingCategory.set(true);
    this.auth
      .addCategory(categoryName)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.addingCategory.set(false)),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
          this.taskForm.patchValue({ category: categoryName, newCategory: '' });
        },
        error: (error: unknown) =>
          this.categoryError.set(apiErrorMessage(error, 'Couldn’t add the category. Try again.')),
      });
  }

  setAudioMode(mode: AudioMode): void {
    this.audioMode.set(mode);
    this.audioError.set('');
  }
  async playAudio(): Promise<void> {
    const audio = this.audio()?.nativeElement;
    if (!audio) return;
    audio.volume = this.volume() / 100;
    try {
      await audio.play();
      this.audioError.set('');
    } catch {
      this.audioError.set('Audio could not start. Press Play to try again.');
    }
  }
  toggleAudio(): void {
    const audio = this.audio()?.nativeElement;
    if (!audio) return;
    if (audio.paused) void this.playAudio();
    else audio.pause();
  }
  setVolume(event: Event): void {
    const volume = Number((event.target as HTMLInputElement).value);
    this.volume.set(volume);
    const audio = this.audio()?.nativeElement;
    if (audio) audio.volume = volume / 100;
  }
}
