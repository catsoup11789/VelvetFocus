import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../sessions/session.service';
import { GuestService } from './guest.service';

@Injectable({ providedIn: 'root' })
export class GuestTransferService {
  private readonly auth = inject(AuthService);
  private readonly sessions = inject(SessionService);
  private readonly guest = inject(GuestService);
  private running = false;
  private attempted = '';
  readonly error = signal('');
  readonly transferring = signal(false);
  readonly imported = signal(0);

  constructor() {
    effect(() => {
      const user = this.auth.currentUser();
      const token = this.auth.accessToken;
      if (!user || !token) {
        this.attempted = '';
      } else {
        const key = `${user.id}:${token}`;
        if (this.attempted !== key) {
          this.attempted = key;
          untracked(() => void this.transfer(user.id, token));
        }
      }
    });
  }

  retry(): void {
    const user = this.auth.currentUser();
    const token = this.auth.accessToken;
    if (user && token) void this.transfer(user.id, token);
  }

  private async transfer(owner: string, token: string): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.transferring.set(true);
    this.error.set('');
    try {
      const transferEntries = async () => {
        if (this.auth.accessToken !== token || this.auth.currentUser()?.id !== owner) return;
        let otherOwner = false;
        const entries = this.guest.claim(this.guest.entries(), owner);
        for (const entry of entries) {
          if (this.auth.accessToken !== token || this.auth.currentUser()?.id !== owner) return;
          if (entry.owner && entry.owner !== owner) {
            otherOwner = true;
            continue;
          }
          await firstValueFrom(this.sessions.createCompleted(entry.input, entry.id));
          this.guest.remove(entry.id);
          this.imported.update((count) => count + 1);
        }
        this.guest.pruneClaims();
        if (otherOwner) this.error.set('Some guest sessions are waiting for the account that first tried to transfer them. Sign in to that account on this device to retry.');
      };
      if ('locks' in navigator) {
        await navigator.locks.request('velvetfocus.guest-transfer', transferEntries);
      } else if (this.guest.entries().length) {
        this.error.set('This browser can’t safely transfer guest sessions. Open this site in an up-to-date browser on this device and sign in again.');
      }
    } catch (error) {
      console.error('Unable to transfer guest sessions', error);
      if (this.auth.accessToken === token) {
        this.error.set('We couldn’t transfer your guest sessions. They’re still on this device; check your connection and retry.');
      }
    } finally {
      this.running = false;
      this.transferring.set(false);
      const current = this.auth.currentUser();
      const currentToken = this.auth.accessToken;
      if (current && currentToken && currentToken !== token) void this.transfer(current.id, currentToken);
    }
  }
}
