import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, startWith } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from './core/auth/auth.service';
import { FocusTimerService } from './core/focus/focus-timer.service';
import { FocusAudioService } from './core/focus/focus-audio.service';
import { FloatingTimerComponent } from './shared/floating-timer.component';
import { ConfirmationDialogComponent } from './shared/confirmation-dialog.component';
import { SiteHeaderComponent } from './shared/site-header.component';
import { ToastComponent } from './shared/toast.component';
import { GuestTransferService } from './core/guest/guest-transfer.service';
import { HomeScreenSuggestionComponent } from './shared/home-screen-suggestion.component';

@Component({
  imports: [RouterOutlet, FloatingTimerComponent, ConfirmationDialogComponent, SiteHeaderComponent, ToastComponent, HomeScreenSuggestionComponent],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly focusTimer = inject(FocusTimerService);
  private readonly focusAudio = inject(FocusAudioService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly guestTransfer = inject(GuestTransferService);
  readonly signedIn = this.auth.isAuthenticated;
  private readonly navigation = toSignal(
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd), startWith(null)),
  );
  readonly activePage = computed<'focus' | 'history' | 'stats' | 'preferences' | null>(() => {
    this.navigation();
    const path = this.router.url.split(/[?#]/, 1)[0];
    if (path === '/guest' && !this.auth.isAuthenticated()) return 'focus';
    if (!this.auth.isAuthenticated()) return null;
    switch (path) {
      case '/focus': return 'focus';
      case '/history': return 'history';
      case '/stats': return 'stats';
      case '/preferences': return 'preferences';
      default: return null;
    }
  });
  readonly guestPage = computed(() => {
    this.navigation();
    return this.router.url.split(/[?#]/, 1)[0] === '/guest' && !this.auth.isAuthenticated();
  });

  constructor() {
    this.auth.sessionInvalidated.pipe(takeUntilDestroyed()).subscribe((reason) => {
      this.focusTimer.pause();
      void this.router.navigate(['/auth/login'], { queryParams: { session: reason } });
    });
  }
}
