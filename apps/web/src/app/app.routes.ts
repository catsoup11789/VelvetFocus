import { Routes } from '@angular/router';
import { AuthComponent } from './auth/auth.component';
import { authGuard, homeGuard } from './core/auth/auth.guard';
import { ProfileComponent } from './profile/profile.component';
import { HistoryComponent } from './history/history.component';
import { FocusComponent } from './focus/focus.component';
import { StatsComponent } from './stats/stats.component';
import { inject } from '@angular/core';
import { FocusTimerService } from './core/focus/focus-timer.service';
import { ConfirmationService } from './shared/confirmation.service';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [homeGuard],
    component: AuthComponent,
    data: { mode: 'login' },
    title: 'Sign in | VelvetFocus',
  },
  {
    path: 'auth/login',
    component: AuthComponent,
    data: { mode: 'login' },
    title: 'Sign in | VelvetFocus',
  },
  {
    path: 'auth/signup',
    component: AuthComponent,
    data: { mode: 'signup' },
    title: 'Create account | VelvetFocus',
  },
  {
    path: 'auth/forgot-password',
    component: AuthComponent,
    data: { mode: 'forgot-password' },
    title: 'Reset password | VelvetFocus',
  },
  {
    path: 'auth/reset-sent',
    component: AuthComponent,
    data: { mode: 'reset-sent' },
    title: 'Password reset | VelvetFocus',
  },
  {
    path: 'auth/reset-password',
    component: AuthComponent,
    data: { mode: 'reset-password' },
    title: 'Choose a new password | VelvetFocus',
  },
  {
    path: 'auth/reset-complete',
    component: AuthComponent,
    data: { mode: 'reset-complete' },
    title: 'Password updated | VelvetFocus',
  },
  {
    path: 'guest',
    component: FocusComponent,
    data: { guest: true },
    canDeactivate: [() => {
      const timer = inject(FocusTimerService);
      return timer.state()?.pending && timer.saveError()
        ? inject(ConfirmationService).confirm({
            title: 'Leave without saving this session?',
            message: 'This session couldn’t be saved on this device. It won’t transfer to an account unless you return to this tab and retry saving it.',
            confirmLabel: 'Leave anyway',
          })
        : true;
    }],
    title: 'Focus | VelvetFocus',
  },
  {
    path: 'focus',
    canActivate: [authGuard],
    component: FocusComponent,
    title: 'Focus | VelvetFocus',
  },
  {
    path: 'stats',
    canActivate: [authGuard],
    component: StatsComponent,
    title: 'Focus stats | VelvetFocus',
  },
  {
    path: 'history',
    canActivate: [authGuard],
    component: HistoryComponent,
    title: 'Session history | VelvetFocus',
  },
  {
    path: 'preferences',
    canActivate: [authGuard],
    component: ProfileComponent,
    title: 'Profile & Preferences | VelvetFocus',
  },
  { path: '**', redirectTo: 'auth/login' },
];
