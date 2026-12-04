import { afterNextRender, Component, DestroyRef, Injector, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import { LiveStatusComponent } from '../shared/live-status.component';
import type { AudioMode, UserSummary } from '../core/auth/user.types';

type PreferenceDuration = 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes';

@Component({
  imports: [LiveStatusComponent, ReactiveFormsModule, RouterLink],
  selector: 'app-profile',
  styleUrl: './profile.css',
  templateUrl: './profile.html',
})
export class ProfileComponent {
  private readonly authService = inject(AuthService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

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

  readonly preferencesForm = this.formBuilder.nonNullable.group({
    focusMinutes: [25, [Validators.required, Validators.min(1), Validators.max(120)]],
    shortBreakMinutes: [5, [Validators.required, Validators.min(1), Validators.max(30)]],
    longBreakMinutes: [15, [Validators.required, Validators.min(1), Validators.max(60)]],
    selectedTrack: ['midnight-study' as const, Validators.required],
    audioMode: ['focus' as AudioMode, Validators.required],
  });

  readonly categoryForm = this.formBuilder.nonNullable.group({
    categoryName: ['', [Validators.required, Validators.maxLength(30)]],
  });

  constructor() {
    this.loadProfile();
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
      this.statusMessage.set('Fix the highlighted fields before saving.');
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
          this.statusMessage.set('Preferences saved.');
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
      return;
    }

    const categoryName = this.categoryForm.controls.categoryName.value.trim();
    if (!categoryName) {
      this.categoryForm.controls.categoryName.setErrors({ required: true });
      this.categoryForm.controls.categoryName.markAsTouched();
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
          this.statusMessage.set(`${categoryName} added to your categories.`);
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

  removeCategory(categoryName: string): void {
    if (this.categoryRequestPending()) return;

    const confirmed = window.confirm(
      `Remove “${categoryName}” from your saved categories? Existing sessions won’t be deleted.`,
    );
    if (!confirmed) return;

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
          this.statusMessage.set(`${categoryName} removed. Existing sessions are unchanged.`);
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

  signOut(): void {
    this.authService.signOut();
    void this.router.navigate(['/auth/login']);
  }
}
