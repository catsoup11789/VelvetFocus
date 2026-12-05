import { DestroyRef, Injectable, inject, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly destroyRef = inject(DestroyRef);
  private timeout?: ReturnType<typeof setTimeout>;
  private previousFocus: HTMLElement | null = null;
  readonly message = signal('');
  readonly description = signal('');

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.timeout));
  }

  show(message: string, description = ''): void {
    clearTimeout(this.timeout);
    if (!(document.activeElement instanceof HTMLElement && document.activeElement.closest('app-toast'))) {
      this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    this.message.set(message);
    this.description.set(description);
    if (!(document.activeElement instanceof HTMLElement && document.activeElement.closest('app-toast'))) {
      this.resume();
    }
  }

  pause(): void {
    clearTimeout(this.timeout);
  }

  resume(): void {
    clearTimeout(this.timeout);
    if (this.message()) this.timeout = setTimeout(() => this.dismiss(), 4000);
  }

  dismiss(): void {
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('app-toast')) {
      if (this.previousFocus?.isConnected) this.previousFocus.focus();
      else document.activeElement.blur();
    }
    clearTimeout(this.timeout);
    this.message.set('');
    this.description.set('');
    this.previousFocus = null;
  }
}
