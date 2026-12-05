import { Injectable, signal } from '@angular/core';
import type { UserSummary } from '../auth/user.types';
import type { SessionInput } from '../sessions/session.service';

export interface GuestSession {
  id: string;
  input: SessionInput;
  owner: string | null;
}

const PREFIX = 'velvetfocus.guest-session.';
const CLAIMS_KEY = 'velvetfocus.guest-claims';

export const GUEST_USER: UserSummary = {
  id: 'guest',
  username: 'Guest',
  email: '',
  categories: ['Work', 'School', 'Personal'],
  preferences: {
    focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15,
    selectedTrack: 'chapter-by-lamplight', audioMode: 'focus', theme: 'dark',
  },
};

@Injectable({ providedIn: 'root' })
export class GuestService {
  readonly active = signal(false);
  readonly completed = signal(false);
  readonly error = signal('');

  save(id: string, input: SessionInput): boolean {
    try {
      const key = PREFIX + id;
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, JSON.stringify({ id, input, owner: null } satisfies GuestSession));
      }
      this.error.set('');
      this.completed.set(true);
      return true;
    } catch (error) {
      console.error('Unable to store guest session', error);
      this.error.set('Your session couldn’t be saved on this device. Free up storage or check your browser settings, then retry.');
      return false;
    }
  }

  entries(): GuestSession[] {
    const entries: GuestSession[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== 'object') throw new Error('Invalid guest session');
      const entry = value as GuestSession;
      if (typeof entry.id !== 'string' || !/^[a-f0-9]{24}$/.test(entry.id) ||
          key !== PREFIX + entry.id || !entry.input || typeof entry.input !== 'object' ||
          !(entry.owner === null || typeof entry.owner === 'string')) {
        throw new Error('Invalid guest session');
      }
      entries.push(entry);
    }
    return entries;
  }

  claim(entries: GuestSession[], owner: string): GuestSession[] {
    const raw = localStorage.getItem(CLAIMS_KEY);
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.values(value).some((item) => typeof item !== 'string')) {
      throw new Error('Invalid guest session claims');
    }
    const claims = value as Record<string, string>;
    const nextClaims: Record<string, string> = {};
    const claimed = entries.map((entry) => {
      const assigned = claims[entry.id] ?? entry.owner ?? owner;
      nextClaims[entry.id] = assigned;
      return { ...entry, owner: assigned };
    });
    if (claimed.length) localStorage.setItem(CLAIMS_KEY, JSON.stringify(nextClaims));
    else localStorage.removeItem(CLAIMS_KEY);
    return claimed;
  }

  remove(id: string): void {
    localStorage.removeItem(PREFIX + id);
  }

  pruneClaims(): void {
    const raw = localStorage.getItem(CLAIMS_KEY);
    if (!raw) return;
    const claims = JSON.parse(raw) as Record<string, string>;
    const ids = new Set(this.entries().map((entry) => entry.id));
    const retained = Object.fromEntries(Object.entries(claims).filter(([id]) => ids.has(id)));
    if (Object.keys(retained).length) localStorage.setItem(CLAIMS_KEY, JSON.stringify(retained));
    else localStorage.removeItem(CLAIMS_KEY);
  }
}
