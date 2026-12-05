import { DatePipe } from '@angular/common';
import {
  Component,
  afterNextRender,
  DestroyRef,
  Injector,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import type { UserSummary } from '../core/auth/user.types';
import { FocusTimerService, type TimerMode } from '../core/focus/focus-timer.service';
import { FocusAudioService } from '../core/focus/focus-audio.service';
import { AUDIO_TRACKS } from '../core/focus/audio-tracks';
import { CompletionAlertsService } from '../core/focus/completion-alerts.service';
import { SessionService, type SessionPage } from '../core/sessions/session.service';
import { SelectComponent } from '../shared/select.component';
import { ConfirmationService } from '../shared/confirmation.service';
import { ToastService } from '../shared/toast.service';
import { GUEST_USER, GuestService } from '../core/guest/guest.service';
import { GuestTransferService } from '../core/guest/guest-transfer.service';

const ADD_CATEGORY = '__velvetfocus_add_new_category_option__';

@Component({
  selector: 'app-focus',
  imports: [DatePipe, FormsModule, ReactiveFormsModule, RouterLink, SelectComponent],
  templateUrl: './focus.html',
  styleUrls: ['./focus.css', './focus-segmented.css', './focus-timer-layout.css', './guest.css'],
})
export class FocusComponent {
  private readonly auth = inject(AuthService);
  private readonly sessions = inject(SessionService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmations = inject(ConfirmationService);
  private readonly toast = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private selectedCategory = 'General';
  readonly timer = inject(FocusTimerService);
  readonly alerts = inject(CompletionAlertsService);
  readonly audio = inject(FocusAudioService);
  readonly guest = inject(GuestService);
  private readonly guestTransfer = inject(GuestTransferService);
  readonly isGuest = this.route.snapshot.data['guest'] === true;
  readonly trackOptions = AUDIO_TRACKS;
  readonly user = signal<UserSummary | null>(null);
  readonly today = signal<SessionPage | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly todayError = signal('');
  readonly categoryError = signal('');
  readonly addingCategory = signal(false);
  readonly creatingCategory = signal(false);
  readonly submitted = signal(false);
  readonly categoryOptions = computed(() => {
    const categories = this.user()?.categories ?? [];
    const current = this.timer.state()?.category;
    return ['General', ...categories.filter((category) => category !== 'General'),
      ...(current && current !== 'General' && !categories.includes(current) ? [current] : [])]
      .map((value) => ({ value, label: value }))
      .concat(this.isGuest ? [] : [{ value: ADD_CATEGORY, label: '+ Add a category' }]);
  });
  readonly now = new Date();
  readonly taskForm = this.fb.nonNullable.group({
    task: ['', [Validators.required, Validators.maxLength(100)]],
    category: ['General', Validators.required],
    newCategory: ['', Validators.maxLength(30)],
  });
  readonly remaining = this.timer.remaining;
  readonly elapsedProgress = computed(() => {
    const state = this.timer.state();
    return state && state.durationMs > 0
      ? Math.max(0, Math.min(1, (state.durationMs - state.remainingMs) / state.durationMs))
      : 0;
  });
  constructor() {
    if (this.isGuest && this.auth.isAuthenticated()) {
      void this.router.navigateByUrl('/focus');
      return;
    }
    if (this.isGuest) {
      this.guest.active.set(true);
      this.destroyRef.onDestroy(() => {
        this.timer.pause();
        this.guest.active.set(false);
      });
    }
    this.taskForm.controls.category.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      if (value === ADD_CATEGORY) {
        this.taskForm.controls.category.setValue(this.selectedCategory, { emitEvent: false });
        this.categoryError.set('');
        this.creatingCategory.set(true);
        afterNextRender(() => document.getElementById('focus-new-category')?.focus(), { injector: this.injector });
      } else {
        this.selectedCategory = value;
        this.creatingCategory.set(false);
        this.categoryError.set('');
      }
    });
    effect(() => {
      if (this.timer.message() === 'Focus complete. Session saved.') this.loadToday();
    });
    effect(() => {
      if (!this.isGuest && this.guestTransfer.imported()) untracked(() => this.loadToday());
    });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    if (this.isGuest) {
      this.user.set(GUEST_USER);
      this.timer.connect(GUEST_USER);
      const state = this.timer.state()!;
      this.taskForm.patchValue({ task: state.task, category: state.category });
      this.loading.set(false);
      return;
    }
    this.auth
      .getProfile()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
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
          this.todayError.set(apiErrorMessage(error, 'We couldn’t load today’s sessions. Try again.')),
      });
  }

  start(): void {
    if (this.creatingCategory() || this.addingCategory()) return;
    if (this.timer.state()?.mode === 'focus') {
      this.submitted.set(true);
      const { task, category } = this.taskForm.getRawValue();
      if (!task.trim()) this.taskForm.controls.task.setErrors({ required: true });
      if (this.taskForm.controls.task.invalid || this.taskForm.controls.category.invalid) {
        this.taskForm.controls.task.markAsTouched();
        document.getElementById(this.taskForm.controls.task.invalid ? 'focus-task' : 'focus-category')?.focus();
        return;
      }
      this.timer.setTask(task.trim(), category);
    }
    this.timer.start();
  }

  clearTask(): void {
    if (this.timer.state()?.deadline) return;
    this.taskForm.controls.task.reset();
    this.submitted.set(false);
    this.timer.clearTask();
    document.getElementById('focus-task')?.focus();
  }

  async selectMode(mode: TimerMode): Promise<void> {
    const state = this.timer.state();
    if (
      state &&
      (state.deadline || state.remainingMs < state.durationMs) &&
      !(await this.confirmTimerAction('Switch timers?', 'Switch timer', state))
    )
      return;
    this.timer.select(mode);
  }
  async reset(): Promise<void> {
    const state = this.timer.state();
    if (
      state &&
      (state.deadline || state.remainingMs < state.durationMs) &&
      !(await this.confirmTimerAction('Reset this timer?', 'Reset timer', state))
    )
      return;
    this.timer.reset();
  }
  async skip(): Promise<void> {
    const state = this.timer.state();
    if (
      state &&
      (state.deadline || state.remainingMs < state.durationMs) &&
      !(await this.confirmTimerAction(
        'Skip this timer?',
        'Skip timer',
        state,
        state.mode === 'focus'
          ? 'Your current progress will be lost and this focus session won’t be saved. The break timer won’t start automatically.'
          : 'Your current break progress will be lost. The focus timer won’t start automatically.',
      ))
    )
      return;
    this.timer.skip();
  }
  private async confirmTimerAction(
    title: string,
    confirmLabel: string,
    previous: NonNullable<ReturnType<FocusTimerService['state']>>,
    message = 'Your current progress will be lost.',
  ): Promise<boolean> {
    const confirmed = await this.confirmations.confirm({
      title,
      message,
      confirmLabel,
    });
    const current = this.timer.state();
    return confirmed && !this.destroyRef.destroyed && !!current &&
      current.mode === previous.mode && current.deadline === previous.deadline &&
      current.completedFocuses === previous.completedFocuses;
  }
  addCategory(): void {
    if (this.addingCategory() || this.timer.state()?.deadline) return;
    const categoryName = this.taskForm.controls.newCategory.value.trim();
    if (!categoryName || this.taskForm.controls.newCategory.invalid) {
      this.categoryError.set('Enter a category name of up to 30 characters.');
      document.getElementById('focus-new-category')?.focus();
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
          this.toast.show('Category added.', `${categoryName} is ready to use.`);
          afterNextRender(() => document.getElementById('focus-category')?.focus(), { injector: this.injector });
        },
        error: (error: unknown) =>
          this.categoryError.set(apiErrorMessage(error, 'We couldn’t add that category. Try again.')),
      });
  }

  cancelCategory(): void {
    if (this.addingCategory()) return;
    this.creatingCategory.set(false);
    this.categoryError.set('');
    this.taskForm.controls.newCategory.reset();
    afterNextRender(() => document.getElementById('focus-category')?.focus(), { injector: this.injector });
  }

  setVolume(event: Event): void {
    const volume = Number((event.target as HTMLInputElement).value);
    this.audio.setVolume(volume);
  }
}
