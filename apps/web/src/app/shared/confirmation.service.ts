import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

export interface ConfirmationOptions {
  title: string;
  message: string;
  confirmLabel: string;
}

@Injectable({ providedIn: 'root' })
export class ConfirmationService {
  private readonly router = inject(Router);
  private resolvePending: ((confirmed: boolean) => void) | null = null;
  readonly pending = signal<ConfirmationOptions | null>(null);

  constructor() {
    this.router.events.pipe(
      filter((event) => event instanceof NavigationStart),
      takeUntilDestroyed(),
    ).subscribe(() => this.respond(false));
  }

  confirm(options: ConfirmationOptions): Promise<boolean> {
    if (this.resolvePending) return Promise.resolve(false);
    this.pending.set(options);
    return new Promise((resolve) => {
      this.resolvePending = resolve;
    });
  }

  respond(confirmed: boolean): void {
    const resolve = this.resolvePending;
    if (!resolve) return;
    this.resolvePending = null;
    this.pending.set(null);
    resolve(confirmed);
  }
}
