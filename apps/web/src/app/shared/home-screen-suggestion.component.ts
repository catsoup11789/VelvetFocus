import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FocusTimerService } from '../core/focus/focus-timer.service';
import { GuestService } from '../core/guest/guest.service';

const DISMISSED_KEY = 'velvetfocus.home-screen-suggestion-dismissed';

@Component({
  selector: 'app-home-screen-suggestion',
  styleUrl: './home-screen-suggestion.css',
  template: `
    @if (visible()) {
      <section class="home-screen-suggestion" aria-labelledby="home-screen-title">
        <div>
          <h2 id="home-screen-title">Keep VelvetFocus close</h2>
          <p role="status">
            @if (platform === 'ios') {
              In Safari, tap Share, then Add to Home Screen.
            } @else {
              Open your browser menu and choose Install app or Add to Home screen.
            }
            The app still needs an internet connection.
          </p>
          @if (guest.active()) {
            <p class="home-screen-guest">Guest sessions may not carry over to the installed app. Sign in or create an account in this browser first to keep them.</p>
          }
          @if (error()) { <p class="home-screen-error" role="alert">{{ error() }}</p> }
        </div>
        <button type="button" (click)="dismiss()">Dismiss</button>
      </section>
    }
  `,
})
export class HomeScreenSuggestionComponent {
  private readonly timer = inject(FocusTimerService);
  readonly guest = inject(GuestService);
  readonly visible = signal(false);
  readonly error = signal('');
  readonly platform = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    ? 'ios'
    : /Android/i.test(navigator.userAgent) ? 'android' : null;

  constructor() {
    this.timer.focusCompleted.pipe(takeUntilDestroyed()).subscribe(() => {
      const standalone = window.matchMedia('(display-mode: standalone)').matches ||
        ('standalone' in navigator && navigator.standalone === true);
      if (!this.platform || standalone) return;
      try {
        if (localStorage.getItem(DISMISSED_KEY) !== 'true') this.visible.set(true);
      } catch (error) {
        console.error('Unable to read home-screen suggestion preference', error);
        this.error.set('Your browser couldn’t remember this suggestion’s dismissal.');
        this.visible.set(true);
      }
    });
  }

  dismiss(): void {
    try {
      localStorage.setItem(DISMISSED_KEY, 'true');
      this.visible.set(false);
      this.error.set('');
    } catch (error) {
      console.error('Unable to save home-screen suggestion preference', error);
      this.error.set('Your browser couldn’t remember this dismissal. Check your browser storage settings.');
    }
  }
}
