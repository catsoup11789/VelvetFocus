import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NavigationEnd, NavigationStart, Router, RouterLink } from '@angular/router';
import { filter, startWith } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { CompletionAlertsService } from '../core/focus/completion-alerts.service';
import { FocusTimerService } from '../core/focus/focus-timer.service';
import { FocusAudioService } from '../core/focus/focus-audio.service';
import { ConfirmationService } from './confirmation.service';
import { SelectComponent } from './select.component';

@Component({
  selector: 'app-floating-timer',
  imports: [RouterLink, ReactiveFormsModule, SelectComponent],
  styleUrl: './floating-timer.css',
  template: `
    @if (visible() && timer.restoreError()) {
      <aside #timerSurface class="timer-float timer-float--restore" role="alert">{{ timer.restoreError() }} <a routerLink="/focus">Open Focus</a></aside>
    }
    @if (visible() && timer.state(); as state) {
      <aside #floatingTimer #timerSurface class="timer-float" [class.timer-float--expanded]="mobileExpanded()" aria-label="Current timer">
        <div class="timer-float__header">
          <span class="timer-float__mode">{{ state.mode === 'focus' ? 'Time to focus' : state.mode === 'short' ? 'Short break' : 'Long break' }}</span>
          <a class="timer-float__link" routerLink="/focus" aria-label="Open focus timer">Open Focus <span aria-hidden="true">→</span></a>
        </div>
        <div class="timer-float__body">
          <div class="timer-float__details">
            <strong aria-label="Time remaining">{{ remaining() }}</strong>
            @if (state.task) { <span class="timer-task" [attr.title]="state.task">{{ state.task }}</span> }
          </div>
          <div class="timer-float__actions">
            <button type="button" class="timer-float__primary" [disabled]="!state.deadline && !!state.pending"
              (click)="toggle()">{{ state.deadline ? 'Pause' : state.remainingMs < state.durationMs ? 'Resume' : 'Start' }}</button>
            <button type="button" [disabled]="!!state.pending" (click)="reset()">Reset</button>
          </div>
          <div class="timer-float__mobile-actions">
            <button type="button" class="timer-float__primary" [disabled]="!state.deadline && !!state.pending"
              (click)="toggle()">{{ state.deadline ? 'Pause' : state.remainingMs < state.durationMs ? 'Resume' : 'Start' }}</button>
            <button type="button" aria-label="More timer controls" [attr.aria-expanded]="mobileExpanded()"
              aria-controls="timer-mobile-extra" (click)="mobileExpanded.set(!mobileExpanded())">
              {{ mobileExpanded() ? 'Less' : 'More' }}
            </button>
          </div>
        </div>
        <div id="timer-mobile-extra" class="timer-float__mobile-extra" [hidden]="!mobileExpanded()">
          @if (state.task) { <span class="timer-task" [attr.title]="state.task">{{ state.task }}</span> }
          <button type="button" [disabled]="!!state.pending" (click)="reset()">Reset</button>
        </div>
        @if (timer.saveError()) { <div class="timer-float__notice" role="alert"><span>{{ timer.saveError() }}</span><button type="button" [disabled]="timer.saving()" (click)="timer.savePending()">Retry save</button></div> }
        @if (alerts.error()) { <div class="timer-float__notice" role="alert">{{ alerts.error() }}</div> }
        @if (audio.error()) {
          <div class="timer-float__notice timer-float__notice--audio">
            <span role="alert">{{ audio.error() }}</span>
            <button type="button" aria-label="Retry audio" [disabled]="audio.mode() === 'mute'" (click)="retryAudio($event)">Retry</button>
          </div>
        }
      </aside>
    }
    <dialog #taskDialog class="timer-task-dialog" aria-labelledby="timer-task-title" (cancel)="$event.preventDefault(); closeTaskDialog()">
      @if (taskDialogOpen()) {
      <form [formGroup]="taskForm" (ngSubmit)="startTask()" novalidate>
        <h2 id="timer-task-title">Start a focus session</h2>
        <p>What would you like to work on?</p>
        <label for="floating-task">Task name <span class="vf-required" aria-hidden="true">Required</span></label>
        <input #taskInput id="floating-task" aria-label="Task name" formControlName="task" maxlength="100" required
          placeholder="What are you working on?" autofocus
          [attr.aria-invalid]="taskSubmitted() && taskForm.controls.task.invalid"
          [attr.aria-describedby]="taskSubmitted() && taskForm.controls.task.invalid ? 'floating-task-error' : null" />
        @if (taskSubmitted() && taskForm.controls.task.invalid) {
          <p id="floating-task-error" class="timer-task-dialog__error" role="alert">Enter a task name.</p>
        }
        <label for="floating-category">Category</label>
        <app-select controlId="floating-category" label="Category" formControlName="category" [options]="categoryOptions()" />
        <div class="timer-task-dialog__actions">
          <button type="button" (click)="closeTaskDialog()">Cancel</button>
          <button type="submit" class="timer-task-dialog__primary">Start focus</button>
        </div>
      </form>
      }
    </dialog>
  `,
})
export class FloatingTimerComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmations = inject(ConfirmationService);
  private readonly fb = inject(FormBuilder);
  private readonly taskDialog = viewChild<ElementRef<HTMLDialogElement>>('taskDialog');
  private readonly taskInput = viewChild<ElementRef<HTMLInputElement>>('taskInput');
  private readonly floatingTimer = viewChild<ElementRef<HTMLElement>>('floatingTimer');
  private readonly timerSurfaces = viewChildren<ElementRef<HTMLElement>>('timerSurface');
  readonly timer = inject(FocusTimerService);
  readonly alerts = inject(CompletionAlertsService);
  readonly audio = inject(FocusAudioService);
  readonly taskSubmitted = signal(false);
  readonly taskDialogOpen = signal(false);
  readonly mobileExpanded = signal(false);
  readonly taskForm = this.fb.nonNullable.group({
    task: ['', [Validators.required, Validators.maxLength(100)]],
    category: ['General', Validators.required],
  });
  readonly categoryOptions = computed(() => {
    const categories = this.auth.currentUser()?.categories ?? [];
    const current = this.timer.state()?.category;
    return ['General', ...categories.filter((category) => category !== 'General'),
      ...(current && current !== 'General' && !categories.includes(current) ? [current] : [])]
      .map((value) => ({ value, label: value }));
  });
  private readonly navigation = toSignal(
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd), startWith(null)),
  );
  readonly visible = computed(() => {
    this.navigation();
    return this.auth.isAuthenticated() && !this.router.url.startsWith('/focus') && !this.router.url.startsWith('/auth/');
  });
  readonly remaining = this.timer.remaining;

  constructor() {
    this.router.events.pipe(
      filter((event) => event instanceof NavigationStart),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => this.closeTaskDialog());
    effect(() => {
      const user = this.auth.currentUser();
      if (user && this.auth.isAuthenticated()) untracked(() => this.timer.connect(user));
    });
    effect(() => {
      const dialog = this.taskDialog()?.nativeElement;
      const input = this.taskInput()?.nativeElement;
      if (this.taskDialogOpen() && dialog && input && !dialog.open) {
        dialog.showModal();
        input.focus();
      }
    });
    effect((onCleanup) => {
      const surfaces = this.timerSurfaces().map((surface) => surface.nativeElement);
      if (!surfaces.length) return;
      const root = document.documentElement;
      const updateHeight = () => {
        const height = Math.max(...surfaces.map((surface) => surface.offsetHeight));
        root.style.setProperty('--floating-timer-height', `${height}px`);
      };
      const observer = new ResizeObserver(updateHeight);
      surfaces.forEach((surface) => observer.observe(surface));
      updateHeight();
      onCleanup(() => {
        observer.disconnect();
        root.style.removeProperty('--floating-timer-height');
      });
    });
    if (this.auth.isAuthenticated() && !this.auth.currentUser() &&
        Object.keys(sessionStorage).some((key) => key.startsWith('velvetfocus.timer.'))) {
      this.auth.getProfile().subscribe({
        error: () => this.timer.restoreError.set('We couldn’t restore your timer. Open Focus and try again.'),
      });
    }
  }

  toggle(): void {
    if (this.timer.state()?.deadline) {
      this.timer.pause();
      return;
    }
    const state = this.timer.state();
    if (!state || state.deadline || state.pending) return;
    if (state.mode !== 'focus' || (state.remainingMs < state.durationMs && state.task.trim())) {
      this.timer.start();
      return;
    }
    this.taskForm.reset({ task: state.task, category: state.category });
    this.taskSubmitted.set(false);
    this.taskDialogOpen.set(true);
  }

  startTask(): void {
    const state = this.timer.state();
    if (!state || state.mode !== 'focus' || state.deadline || state.pending) {
      this.closeTaskDialog();
      return;
    }
    this.taskSubmitted.set(true);
    const { task, category } = this.taskForm.getRawValue();
    if (!task.trim()) this.taskForm.controls.task.setErrors({ required: true });
    if (this.taskForm.invalid) {
      document.getElementById(this.taskForm.controls.task.invalid ? 'floating-task' : 'floating-category')?.focus();
      return;
    }
    this.timer.setTask(task.trim(), category);
    this.closeTaskDialog();
    this.timer.start();
  }

  closeTaskDialog(): void {
    const dialog = this.taskDialog()?.nativeElement;
    if (dialog?.open) dialog.close();
    this.taskDialogOpen.set(false);
  }

  async retryAudio(event: Event): Promise<void> {
    const button = event.currentTarget;
    if (await this.audio.retry() && document.activeElement === button) {
      const buttons = this.floatingTimer()?.nativeElement.querySelectorAll<HTMLButtonElement>('.timer-float__primary');
      Array.from(buttons ?? []).find((control) => control.getClientRects().length > 0 && !control.disabled)?.focus();
    }
  }

  async reset(): Promise<void> {
    const state = this.timer.state();
    if (!state || state.pending) return;
    if (state.deadline || state.remainingMs < state.durationMs) {
      const confirmed = await this.confirmations.confirm({
        title: 'Reset this timer?', message: 'Your current progress will be lost.', confirmLabel: 'Reset timer',
      });
      const current = this.timer.state();
      if (!confirmed || this.destroyRef.destroyed || !current || current.pending ||
          current.mode !== state.mode || current.deadline !== state.deadline ||
          current.completedFocuses !== state.completedFocuses) return;
    }
    this.timer.reset();
  }
}
