import { Component, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink],
  styleUrl: './site-header.css',
  template: `
    <header class="site-header">
      <div class="site-header__inner">
        <a class="site-brand" routerLink="/preferences">
          <span class="site-brand__mark" aria-hidden="true"></span><span>VelvetFocus</span>
        </a>
        <nav class="site-nav" aria-label="Main navigation">
          <a routerLink="/focus" [attr.aria-current]="active() === 'focus' ? 'page' : null"
            >Focus</a
          >
          <a routerLink="/history" [attr.aria-current]="active() === 'history' ? 'page' : null">
            <span class="site-nav__desktop">Session history</span
            ><span class="site-nav__mobile">History</span>
          </a>
          <a routerLink="/stats" [attr.aria-current]="active() === 'stats' ? 'page' : null">Stats</a>
          <a
            routerLink="/preferences"
            [attr.aria-current]="active() === 'preferences' ? 'page' : null"
          >
            <span class="site-nav__desktop">Preferences</span
            ><span class="site-nav__mobile">Profile</span>
          </a>
        </nav>
        <button class="site-sign-out" type="button" aria-label="Sign out" (click)="signOut()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
        </button>
      </div>
    </header>
  `,
})
export class SiteHeaderComponent {
  readonly active = input.required<'focus' | 'history' | 'stats' | 'preferences'>();
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  signOut(): void {
    this.auth.signOut();
    void this.router.navigate(['/auth/login']);
  }
}
