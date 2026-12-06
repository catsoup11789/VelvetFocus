import { HttpClient } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Observable, Subject, tap } from 'rxjs';
import type { ApiUserResponse, AuthResponse, UserPreferences, UserSummary } from './user.types';
import { ThemeService } from '../theme.service';
import type { SignupUse } from './signup-uses';

const TOKEN_STORAGE_KEY = 'velvetfocus.access-token';

export class AuthStorageError extends Error {
  constructor() {
    super('Your browser couldn’t save your sign-in. Check your browser storage settings and try again.');
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly theme = inject(ThemeService);
  private readonly userState = signal<UserSummary | null>(null);
  private readonly tokenState = signal<string | null>(this.restoreToken());
  private readonly invalidations = new Subject<'expired' | 'changed'>();

  readonly currentUser = this.userState.asReadonly();
  readonly isAuthenticated = computed(() => this.tokenState() !== null);
  readonly sessionInvalidated = this.invalidations.asObservable();

  constructor() {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key !== TOKEN_STORAGE_KEY && event.key !== null)) return;
      if (this.tokenState() && localStorage.getItem(TOKEN_STORAGE_KEY) !== this.tokenState()) {
        sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        this.clearState();
        this.invalidations.next('changed');
      }
    };
    window.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', onStorage));
  }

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
    const token = this.accessToken;
    return this.http
      .get<ApiUserResponse>('/api/users/me')
      .pipe(tap(({ user }) => {
        if (token && this.accessToken === token) {
          this.userState.set(user);
          this.theme.apply(user.preferences.theme);
        }
      }));
  }

  updatePreferences(preferences: UserPreferences): Observable<ApiUserResponse> {
    const token = this.accessToken;
    return this.http
      .put<ApiUserResponse>('/api/users/preferences', preferences)
      .pipe(tap(({ user }) => {
        if (token && this.accessToken === token) {
          this.userState.set(user);
          this.theme.apply(user.preferences.theme);
        }
      }));
  }

  addCategory(categoryName: string): Observable<ApiUserResponse> {
    const token = this.accessToken;
    return this.http
      .post<ApiUserResponse>('/api/users/categories', { categoryName })
      .pipe(tap(({ user }) => { if (token && this.accessToken === token) this.userState.set(user); }));
  }

  deleteCategory(categoryName: string): Observable<ApiUserResponse> {
    const token = this.accessToken;
    return this.http
      .delete<ApiUserResponse>(`/api/users/categories/${encodeURIComponent(categoryName)}`)
      .pipe(tap(({ user }) => { if (token && this.accessToken === token) this.userState.set(user); }));
  }

  deleteAccount(password: string): Observable<void> {
    return this.http.delete<void>('/api/users/me', { body: { password } });
  }

  signOut(): void {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    if (localStorage.getItem(TOKEN_STORAGE_KEY) === this.tokenState()) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
    this.clearState();
  }

  expireSession(token: string): void {
    if (this.tokenState() !== token) return;
    this.signOut();
    this.invalidations.next('expired');
  }

  private clearState(): void {
    this.tokenState.set(null);
    this.userState.set(null);
    this.theme.apply('dark');
  }

  private acceptAuthentication(response: AuthResponse): void {
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, response.token);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch (error) {
      console.error('Unable to persist sign-in', error);
      throw new AuthStorageError();
    }
    this.tokenState.set(response.token);
    this.userState.set(response.user);
    this.theme.apply(response.user.preferences.theme);
  }

  private restoreToken(): string | null {
    const persisted = localStorage.getItem(TOKEN_STORAGE_KEY);
    const previous = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (previous) {
      if (!persisted) localStorage.setItem(TOKEN_STORAGE_KEY, previous);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
    return persisted ?? previous;
  }
}
