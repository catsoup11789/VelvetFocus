import { Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { FocusTimerService } from './focus-timer.service';
import { GuestService } from '../guest/guest.service';

@Injectable()
export class TimerTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly timer = inject(FocusTimerService);
  private readonly auth = inject(AuthService);
  private readonly guest = inject(GuestService);
  private readonly routeTitle = signal('VelvetFocus');

  constructor() {
    super();
    effect(() => {
      const state = this.timer.state();
      const fallback = this.routeTitle();
      if ((!this.auth.isAuthenticated() && !this.guest.active()) || !state ||
          (!state.deadline && state.remainingMs >= state.durationMs)) {
        this.title.setTitle(fallback);
        return;
      }
      const mode = state.mode === 'focus' ? 'Focus' : state.mode === 'short' ? 'Short break' : 'Long break';
      const paused = state.deadline ? '' : 'Paused · ';
      this.title.setTitle(`${paused}${this.timer.remaining()} · ${mode} | VelvetFocus`);
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.routeTitle.set(this.buildTitle(snapshot) ?? 'VelvetFocus');
  }
}
