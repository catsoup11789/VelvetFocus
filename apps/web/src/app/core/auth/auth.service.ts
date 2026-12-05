import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import type { ApiUserResponse, AuthResponse, UserPreferences, UserSummary } from './user.types';
import { ThemeService } from '../theme.service';
import type { SignupUse } from './signup-uses';

const TOKEN_STORAGE_KEY = 'velvetfocus.access-token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly theme = inject(ThemeService);
  private readonly userState = signal<UserSummary | null>(null);
  private readonly tokenState = signal<string | null>(sessionStorage.getItem(TOKEN_STORAGE_KEY));

  readonly currentUser = this.userState.asReadonly();
  readonly isAuthenticated = computed(() => this.tokenState() !== null);

  get accessToken(): string | null {
    return this.tokenState();
  }

  register(credentials: {
    username: string;
    email: string;
    password: string;
    uses?: SignupUse[];
  }): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/auth/register', credentials)
      .pipe(tap((response) => this.acceptAuthentication(response)));
  }

  login(credentials: { email: string; password: string }): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/auth/login', credentials)
      .pipe(tap((response) => this.acceptAuthentication(response)));
  }

  requestPasswordReset(email: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>('/api/auth/password-reset-requests', {
      email,
    });
  }

  passwordRecoveryAvailability(): Observable<{ available: boolean }> {
    return this.http.get<{ available: boolean }>('/api/auth/password-recovery');
  }

  resetPassword(token: string, password: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>('/api/auth/password-resets', {
      token,
      password,
    });
  }

  getProfile(): Observable<ApiUserResponse> {
    return this.http
      .get<ApiUserResponse>('/api/users/me')
      .pipe(tap(({ user }) => {
        this.userState.set(user);
        this.theme.apply(user.preferences.theme);
      }));
  }

  updatePreferences(preferences: UserPreferences): Observable<ApiUserResponse> {
    return this.http
      .put<ApiUserResponse>('/api/users/preferences', preferences)
      .pipe(tap(({ user }) => {
        this.userState.set(user);
        this.theme.apply(user.preferences.theme);
      }));
  }

  addCategory(categoryName: string): Observable<ApiUserResponse> {
    return this.http
      .post<ApiUserResponse>('/api/user/categories', { categoryName })
      .pipe(tap(({ user }) => this.userState.set(user)));
  }

  deleteCategory(categoryName: string): Observable<ApiUserResponse> {
    return this.http
      .delete<ApiUserResponse>(`/api/user/categories/${encodeURIComponent(categoryName)}`)
      .pipe(tap(({ user }) => this.userState.set(user)));
  }

  deleteAccount(password: string): Observable<void> {
    return this.http.delete<void>('/api/users/me', { body: { password } });
  }

  signOut(): void {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    this.tokenState.set(null);
    this.userState.set(null);
    this.theme.apply('dark');
  }

  private acceptAuthentication(response: AuthResponse): void {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, response.token);
    this.tokenState.set(response.token);
    this.userState.set(response.user);
    this.theme.apply(response.user.preferences.theme);
  }
}
