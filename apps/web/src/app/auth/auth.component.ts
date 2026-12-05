import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { apiErrorMessage } from '../core/api-error-message';
import { AuthService } from '../core/auth/auth.service';
import { LiveStatusComponent } from '../shared/live-status.component';
import { ToastService } from '../shared/toast.service';
import { SIGNUP_USES } from '../core/auth/signup-uses';

type AuthMode =
  'login' | 'signup' | 'forgot-password' | 'reset-sent' | 'reset-password' | 'reset-complete';

@Component({
  imports: [LiveStatusComponent, ReactiveFormsModule, RouterLink],
  selector: 'app-auth',
  styleUrl: './auth.css',
  templateUrl: './auth.html',
})
export class AuthComponent {
  readonly signupUses = SIGNUP_USES;
  private readonly formBuilder = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private recoveryCheck?: Subscription;

  readonly mode = signal<AuthMode>('login');
  readonly showPassword = signal(false);
  readonly showConfirmPassword = signal(false);
  readonly pending = signal(false);
  readonly submitted = signal(false);
  readonly statusMessage = signal('');
  readonly requestError = signal('');
  readonly recoveryAvailability = signal<'loading' | 'available' | 'unavailable' | 'error'>('loading');

  readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    confirmPassword: [''],
    uses: this.formBuilder.nonNullable.group({ work: false, school: false, personal: false }),
  });

  constructor() {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      const mode = data['mode'];
      if (isAuthMode(mode)) {
        this.mode.set(mode);
        if (mode === 'login' || mode === 'forgot-password') this.checkRecoveryAvailability();
        this.requestError.set('');
        this.statusMessage.set(
          mode === 'login' && this.route.snapshot.queryParamMap.get('session') === 'expired'
            ? 'Your session has expired. Sign in again to continue.'
            : mode === 'login' && this.route.snapshot.queryParamMap.get('session') === 'changed'
              ? 'Your sign-in changed in another tab. Sign in again to continue here.'
          : mode === 'reset-sent'
            ? 'If an account exists for the email address, a reset link will be sent.'
            : mode === 'reset-complete'
              ? 'Your password has been reset. Sign in with your new password.'
              : '',
        );
        this.submitted.set(false);
        this.showPassword.set(false);
        this.showConfirmPassword.set(false);
        this.form.reset({ email: '', password: '', confirmPassword: '', uses: { work: false, school: false, personal: false } });
      }
    });
  }

  checkRecoveryAvailability(): void {
    this.recoveryCheck?.unsubscribe();
    this.recoveryAvailability.set('loading');
    this.recoveryCheck = this.authService.passwordRecoveryAvailability()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.recoveryAvailability.set(
          result?.available === true ? 'available' : result?.available === false ? 'unavailable' : 'error',
        ),
        error: () => this.recoveryAvailability.set('error'),
      });
  }

  showEmailError(): boolean {
    return (
      this.form.controls.email.invalid && (this.form.controls.email.touched || this.submitted())
    );
  }

  showPasswordError(): boolean {
    return (
      (this.mode() === 'login' || this.mode() === 'signup' || this.mode() === 'reset-password') &&
      this.form.controls.password.invalid &&
      (this.form.controls.password.touched || this.submitted())
    );
  }

  showConfirmPasswordError(): boolean {
    return (
      this.mode() === 'reset-password' &&
      (this.form.controls.confirmPassword.touched || this.submitted()) &&
      (this.form.controls.confirmPassword.value.length === 0 ||
        this.form.controls.confirmPassword.value !== this.form.controls.password.value)
    );
  }

  emailError(): string {
    if (this.form.controls.email.hasError('required')) {
      return 'Enter your email address.';
    }
    return 'Enter a valid email address.';
  }

  passwordError(): string {
    if (this.form.controls.password.hasError('required')) {
      return 'Enter your password.';
    }
    return 'Use at least 6 characters.';
  }

  confirmPasswordError(): string {
    return this.form.controls.confirmPassword.value.length === 0
      ? 'Confirm your new password.'
      : 'Those passwords don’t match yet. Try again.';
  }

  togglePassword(): void {
    this.showPassword.update((visible) => !visible);
  }

  toggleConfirmPassword(): void {
    this.showConfirmPassword.update((visible) => !visible);
  }

  submit(): void {
    this.requestError.set('');
    this.statusMessage.set('');
    this.submitted.set(true);

    const email = this.form.controls.email.value.trim();
    if (this.mode() === 'forgot-password') {
      if (this.recoveryAvailability() !== 'available') return;
      if (this.form.controls.email.invalid) {
        this.form.controls.email.markAsTouched();
        document.getElementById('auth-email')?.focus();
        return;
      }

      this.pending.set(true);
      this.authService
        .requestPasswordReset(email)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => void this.router.navigateByUrl('/auth/reset-sent'),
          error: (error: unknown) => {
            this.pending.set(false);
            this.requestError.set(
              apiErrorMessage(
                error,
                'We couldn’t send a reset link. Check your connection and try again.',
              ),
            );
          },
          complete: () => this.pending.set(false),
        });
      return;
    }

    if (this.mode() === 'reset-password') {
      const token = this.route.snapshot.queryParamMap.get('token') ?? '';
      if (!token) {
        this.requestError.set(
          'This reset link is invalid or has expired. Request a new link and try again.',
        );
        return;
      }

      if (this.form.controls.password.invalid || this.showConfirmPasswordError()) {
        this.form.controls.password.markAsTouched();
        this.form.controls.confirmPassword.markAsTouched();
        document.getElementById(this.form.controls.password.invalid ? 'auth-password' : 'auth-confirm-password')?.focus();
        return;
      }

      this.pending.set(true);
      this.authService
        .resetPassword(token, this.form.controls.password.value)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => void this.router.navigateByUrl('/auth/reset-complete'),
          error: (error: unknown) => {
            this.pending.set(false);
            this.requestError.set(
              apiErrorMessage(
                error,
                'This reset link is invalid or has expired. Request a new link and try again.',
              ),
            );
          },
          complete: () => this.pending.set(false),
        });
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      document.getElementById(this.form.controls.email.invalid ? 'auth-email' : 'auth-password')?.focus();
      return;
    }

    this.pending.set(true);
    const uses = this.signupUses.filter(({ value }) => this.form.controls.uses.controls[value].value)
      .map(({ value }) => value);
    const request =
      this.mode() === 'signup'
        ? this.authService.register({
            username: usernameFromEmail(email),
            email,
            password: this.form.controls.password.value,
            ...(uses.length ? { uses } : {}),
          })
        : this.authService.login({
            email,
            password: this.form.controls.password.value,
          });

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        if (this.mode() === 'signup') {
          this.toast.show('Your account is ready.', 'Opening your preferences.');
        }
        void this.router.navigateByUrl(this.returnUrl());
      },
      error: (error: unknown) => {
        this.pending.set(false);
        this.requestError.set(
          apiErrorMessage(
            error,
            'We couldn’t complete that request. Check your connection and try again.',
          ),
        );
      },
      complete: () => this.pending.set(false),
    });
  }

  private returnUrl(): string {
    const requestedUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    return requestedUrl?.startsWith('/') && !requestedUrl.startsWith('//')
      ? requestedUrl
      : this.mode() === 'signup' ? '/preferences' : '/focus';
  }
}

function isAuthMode(value: unknown): value is AuthMode {
  return (
    value === 'login' ||
    value === 'signup' ||
    value === 'forgot-password' ||
    value === 'reset-sent' ||
    value === 'reset-password' ||
    value === 'reset-complete'
  );
}

function usernameFromEmail(email: string): string {
  const localPart = email.slice(0, email.indexOf('@')).trim();
  return localPart.length >= 3 ? localPart.slice(0, 30) : 'Member';
}
