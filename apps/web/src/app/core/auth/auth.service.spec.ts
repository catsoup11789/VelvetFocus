import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService password recovery', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('checks password recovery availability', () => {
    let available: boolean | undefined;
    service.passwordRecoveryAvailability().subscribe((value) => { available = value.available; });
    const request = http.expectOne('/api/auth/password-recovery');
    expect(request.request.method).toBe('GET');
    request.flush({ available: false });
    expect(available).toBe(false);
  });

  it('sends a reset-link request and returns the API response', () => {
    let response: { message: string } | undefined;
    service.requestPasswordReset('river@example.test').subscribe((value) => {
      response = value;
    });

    const request = http.expectOne('/api/auth/password-reset-requests');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ email: 'river@example.test' });
    request.flush({ message: 'If an account exists, a reset link will be sent.' });

    expect(response?.message).toContain('If an account exists');
  });

  it('sends a new password with the reset token', () => {
    service.resetPassword('one-time-token', 'a-new-password').subscribe();

    const request = http.expectOne('/api/auth/password-resets');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      token: 'one-time-token',
      password: 'a-new-password',
    });
    request.flush({ message: 'Your password has been reset.' });
  });
});
