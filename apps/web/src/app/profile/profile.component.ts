import { afterNextRender, Component, DestroyRef, Injector, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { SelectComponent } from '../shared/select.component';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import { LiveStatusComponent } from '../shared/live-status.component';
import type { AudioMode, UserSummary } from '../core/auth/user.types';
import { AUDIO_TRACKS, type AudioPreference } from '../core/focus/audio-tracks';
import { FocusAudioService } from '../core/focus/focus-audio.service';
import { FocusTimerService } from '../core/focus/focus-timer.service';
import { ConfirmationService } from '../shared/confirmation.service';
import { CompletionAlertsService } from '../core/focus/completion-alerts.service';
import { ToastService } from '../shared/toast.service';
import { THEMES, type Theme } from '../core/theme';
import { ThemeService } from '../core/theme.service';

type PreferenceDuration = 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes';

@Component({
  imports: [LiveStatusComponent, ReactiveFormsModule, SelectComponent],
  selector: 'app-profile',
  styleUrls: ['./profile.css', './profile-alerts.css', './profile-delete.css'],
  templateUrl: './profile.html',
})
export class ProfileComponent {
  readonly trackOptions = [{ value: 'random', label: 'Random track' }, ...AUDIO_TRACKS];
  readonly themeOptions = THEMES;
  private readonly authService = inject(AuthService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmations = inject(ConfirmationService);
  private readonly toast = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly timer = inject(FocusTimerService);
  private readonly theme = inject(ThemeService);
  readonly alerts = inject(CompletionAlertsService);
  readonly audio = inject(FocusAudioService);

  readonly user = signal<UserSummary | null>(null);
  readonly loading = signal(false);
  readonly savingPreferences = signal(false);
  readonly addingCategory = signal(false);
  readonly categoryRequestPending = signal(false);
  readonly statusMessage = signal('');
  readonly loadError = signal('');
  readonly saveError = signal('');
  readonly categoryRequestError = signal('');
  readonly submitted = signal(false);
  readonly categorySubmitted = signal(false);
  readonly deletingAccount = signal(false);
  readonly confirmingDeletion = signal(false);
  readonly deleteAccountOpen = signal(false);
  readonly deleteAccountError = signal('');
  readonly deletePassword = this.formBuilder.nonNullable.control('', [Validators.required, Validators.maxLength(72)]);

  readonly preferencesForm = this.formBuilder.nonNullable.group({
    focusMinutes: [25, [Validators.required, Validators.min(1), Validators.max(120)]],
    shortBreakMinutes: [5, [Validators.required, Validators.min(1), Validators.max(30)]],
    longBreakMinutes: [15, [Validators.required, Validators.min(1), Validators.max(60)]],
    selectedTrack: ['random' as AudioPreference, Validators.required],
    audioMode: ['focus' as AudioMode, Validators.required],
    theme: ['dark' as Theme, Validators.required],
  });

  readonly categoryForm = this.formBuilder.nonNullable.group({
    categoryName: ['', [Validators.required, Validators.maxLength(30)]],
  });

  constructor() {
    this.preferencesForm.controls.selectedTrack.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.audio.stopPreview());
    this.preferencesForm.controls.theme.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((theme) => this.theme.apply(theme));
    this.destroyRef.onDestroy(() => this.theme.apply(this.authService.currentUser()?.preferences.theme));
    this.destroyRef.onDestroy(() => this.audio.stopPreview());
    this.loadProfile();
  }

  async setChime(control: HTMLInputElement): Promise<void> {
    await this.alerts.setChime(control.checked);
    control.checked = this.alerts.chime();
  }

  signOut(): void {
    this.timer.pause();
    this.authService.signOut();
    this.timer.tick();
    this.toast.dismiss();
    void this.router.navigateByUrl('/auth/login');
  }
  async setNotifications(control: HTMLInputElement): Promise<void> {
    await this.alerts.setNotifications(control.checked);
    control.checked = this.alerts.notifications();
  }

  loadProfile(): void {
    this.loading.set(true);
    this.loadError.set('');
    this.authService
      .getProfile()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
          this.preferencesForm.patchValue(user.preferences);
          this.statusMessage.set('Your profile and preferences are up to date.');
        },
        error: (error: unknown) => {
          this.loadError.set(
            apiErrorMessage(
              error,
              'We couldn’t load your profile. Check your connection and try again.',
            ),
          );
          this.statusMessage.set('');
        },
      });
  }

  showPreferenceError(field: PreferenceDuration): boolean {
    const control = this.preferencesForm.controls[field];
    return control.invalid && (control.touched || this.submitted());
  }

  preferenceError(field: PreferenceDuration, maximum: number): string {
    const control = this.preferencesForm.controls[field];
    if (control.hasError('required')) {
      return 'Enter a number of minutes.';
    }
    if (control.hasError('min')) {
      return 'Use at least 1 minute.';
    }
    if (control.hasError('max')) {
      return `Use ${maximum} minutes or less.`;
    }
    return 'Enter a whole number of minutes.';
  }

  savePreferences(): void {
    if (this.savingPreferences()) return;

    this.submitted.set(true);
    this.statusMessage.set('');
    this.saveError.set('');
    if (this.preferencesForm.invalid) {
      this.preferencesForm.markAllAsTouched();
      this.statusMessage.set('Please check the highlighted fields before saving.');
      const fields = [
        ['focusMinutes', 'profile-focus-minutes'],
        ['shortBreakMinutes', 'profile-short-break'],
        ['longBreakMinutes', 'profile-long-break'],
      ] as const;
      const invalid = fields.find(([name]) => this.preferencesForm.controls[name].invalid);
      if (invalid) document.getElementById(invalid[1])?.focus();
      return;
    }

    this.savingPreferences.set(true);
    this.statusMessage.set('Saving your preferences…');
    this.authService
      .updatePreferences(this.preferencesForm.getRawValue())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.savingPreferences.set(false)),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
          this.preferencesForm.controls.theme.setValue(user.preferences.theme ?? 'dark');
          this.statusMessage.set('');
          this.toast.show('Preferences saved', 'Your changes have been saved.');
        },
        error: (error: unknown) => {
          this.saveError.set(
            apiErrorMessage(
              error,
              'We couldn’t save your preferences. Check your connection and try again.',
            ),
          );
          this.statusMessage.set('');
        },
      });
  }

  showCategoryError(): boolean {
    const control = this.categoryForm.controls.categoryName;
    return control.invalid && (control.touched || this.categorySubmitted());
  }

  categoryError(): string {
    if (this.categoryForm.controls.categoryName.hasError('required')) {
      return 'Enter a category name.';
    }
    return 'Use 30 characters or fewer.';
  }

  onCategoryEnter(event: Event): void {
    event.preventDefault();
    this.addCategory();
  }

  addCategory(): void {
    if (this.categoryRequestPending()) return;

    this.categorySubmitted.set(true);
    this.categoryRequestError.set('');
    this.statusMessage.set('');
    if (this.categoryForm.invalid) {
      this.categoryForm.markAllAsTouched();
      document.getElementById('profile-new-category')?.focus();
      return;
    }

    const categoryName = this.categoryForm.controls.categoryName.value.trim();
    if (!categoryName) {
      this.categoryForm.controls.categoryName.setErrors({ required: true });
      this.categoryForm.controls.categoryName.markAsTouched();
      document.getElementById('profile-new-category')?.focus();
      return;
    }

    this.addingCategory.set(true);
    this.categoryRequestPending.set(true);
    this.authService
      .addCategory(categoryName)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.addingCategory.set(false);
          this.categoryRequestPending.set(false);
        }),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
          this.categoryForm.reset();
          this.categorySubmitted.set(false);
          this.statusMessage.set('');
          this.toast.show('Category added.', `${categoryName} is ready to use.`);
        },
        error: (error: unknown) => {
          this.categoryRequestError.set(
            apiErrorMessage(
              error,
              'We couldn’t add that category. Check your connection and try again.',
            ),
          );
          this.statusMessage.set('');
        },
      });
  }

  async removeCategory(categoryName: string): Promise<void> {
    if (this.categoryRequestPending()) return;

    const confirmed = await this.confirmations.confirm({
      title: 'Remove category?',
      message: `Remove “${categoryName}” from your saved categories? Existing sessions won’t be deleted.`,
      confirmLabel: 'Remove category',
    });
    if (!confirmed || this.destroyRef.destroyed || this.categoryRequestPending()) return;

    this.categoryRequestError.set('');
    this.categoryRequestPending.set(true);
    this.statusMessage.set(`Removing ${categoryName}…`);
    this.authService
      .deleteCategory(categoryName)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.categoryRequestPending.set(false)),
      )
      .subscribe({
        next: ({ user }) => {
          this.user.set(user);
          this.statusMessage.set('');
          this.toast.show('Category removed.', `${categoryName} was removed. Existing sessions are unchanged.`);
          afterNextRender(() => document.getElementById('profile-new-category')?.focus(), {
            injector: this.injector,
          });
        },
        error: (error: unknown) => {
          this.categoryRequestError.set(
            apiErrorMessage(
              error,
              'We couldn’t remove that category. Check your connection and try again.',
            ),
          );
          this.statusMessage.set('');
        },
      });
  }

  openAccountDeletion(): void {
    this.deleteAccountOpen.set(true);
    afterNextRender(() => document.getElementById('profile-delete-password')?.focus(), { injector: this.injector });
  }

  cancelAccountDeletion(): void {
    if (this.deletingAccount() || this.confirmingDeletion()) return;
    this.deletePassword.reset();
    this.deleteAccountError.set('');
    this.deleteAccountOpen.set(false);
    afterNextRender(() => document.getElementById('profile-delete-account')?.focus(), { injector: this.injector });
  }

  async deleteAccount(): Promise<void> {
    if (this.deletingAccount() || this.confirmingDeletion()) return;
    this.deleteAccountError.set('');
    if (this.deletePassword.invalid) {
      this.deletePassword.markAsTouched();
      document.getElementById('profile-delete-password')?.focus();
      return;
    }
    this.confirmingDeletion.set(true);
    const confirmed = await this.confirmations.confirm({
      title: 'Permanently delete your account?',
      message: 'Your account, preferences, categories, and all session history will be permanently deleted. This can’t be undone.',
      confirmLabel: 'Delete my account',
    });
    this.confirmingDeletion.set(false);
    if (!confirmed || this.destroyRef.destroyed) {
      if (!this.destroyRef.destroyed) document.getElementById('profile-delete-password')?.focus();
      return;
    }
    const userId = this.user()?.id;
    if (!userId) {
      this.deleteAccountError.set('We couldn’t find your account. Please refresh and try again.');
      return;
    }
    this.deletingAccount.set(true);
    this.authService.deleteAccount(this.deletePassword.value)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.deletingAccount.set(false)))
      .subscribe({
        next: () => {
          this.deletePassword.reset();
          this.authService.signOut();
          this.timer.tick();
          sessionStorage.removeItem(`velvetfocus.timer.${userId}`);
          sessionStorage.removeItem(`velvetfocus.audio.${userId}`);
          sessionStorage.removeItem(`velvetfocus.audio-manual.${userId}`);
          this.toast.show('Account deleted.', 'Your account and session history have been deleted.');
          void this.router.navigateByUrl('/auth/login');
        },
        error: (error: unknown) => {
          this.deleteAccountError.set(apiErrorMessage(error, 'We couldn’t delete your account. Please try again.'));
          document.getElementById('profile-delete-password')?.focus();
        },
      });
  }

  categoryChipClasses(category: string): string {
    const categoryClass = category.toLocaleLowerCase();
    const variant =
      categoryClass === 'coding'
        ? 'profile-category-chip--coding'
        : categoryClass === 'homework'
          ? 'profile-category-chip--homework'
          : categoryClass === 'reading'
            ? 'profile-category-chip--reading'
            : 'profile-category-chip--custom';
    return `profile-category-chip ${variant}`;
  }

}
