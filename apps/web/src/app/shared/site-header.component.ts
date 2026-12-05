import { Component, HostListener, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';
import { FocusTimerService } from '../core/focus/focus-timer.service';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink],
  styleUrl: './site-header.css',
  template: `
    <header class="site-header" [class.site-header--compact]="scrolled()">
      <div class="site-header__inner">
        <a class="vf-brand site-brand" routerLink="/focus" aria-label="VelvetFocus">
          <span class="site-brand__wordmark" aria-hidden="true"><span class="site-brand__word">Velvet</span><span class="site-brand__mark"></span><span class="site-brand__word">Focus</span></span>
        </a>
        <nav class="site-nav" aria-label="Main navigation">
          <a routerLink="/focus" [attr.aria-current]="active() === 'focus' ? 'page' : null"
            ><svg class="vf-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg><span>Focus</span></a
          >
          <a routerLink="/history" [attr.aria-current]="active() === 'history' ? 'page' : null">
            <svg class="vf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v15H5zM8 3v4M16 3v4M5 9h14M8 13h3M8 16h6" /></svg><span class="site-nav__desktop">Session history</span
            ><span class="site-nav__mobile">History</span>
          </a>
          <a routerLink="/stats" [attr.aria-current]="active() === 'stats' ? 'page' : null"><svg class="vf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M6 17v-5M12 17V5M18 17V9" /></svg><span>Stats</span></a>
          <a class="site-nav__account-tab" routerLink="/preferences" [attr.aria-current]="active() === 'preferences' ? 'page' : null">
            <svg class="vf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16M8 4v6M16 14v6" /></svg><span>Preferences</span>
          </a>
          <button class="site-nav__account-tab" type="button" (click)="signOut()">
            <svg class="vf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg><span>Sign out</span>
          </button>
        </nav>
        <div class="site-account">
          <a class="site-preferences" routerLink="/preferences"
            [attr.aria-current]="active() === 'preferences' ? 'page' : null">
            <svg class="vf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16M8 4v6M16 14v6" /></svg><span>Preferences</span>
          </a>
          <button class="site-sign-out" type="button" (click)="signOut()">
            <span>Sign out</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
          </button>
        </div>
      </div>
    </header>
  `,
})
export class SiteHeaderComponent {
  readonly active = input.required<'focus' | 'history' | 'stats' | 'preferences'>();
  readonly scrolled = signal(window.scrollY > 80);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly timer = inject(FocusTimerService);

  @HostListener('window:scroll')
  onScroll(): void {
    if (window.scrollY > 100) {
      this.scrolled.set(true);
    } else if (window.scrollY < 40) {
      this.scrolled.set(false);
    }
  }

  signOut(): void {
    this.timer.pause();
    this.auth.signOut();
    this.timer.tick();
    void this.router.navigate(['/auth/login']);
  }
}
