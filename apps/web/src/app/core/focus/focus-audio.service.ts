import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import type { AudioMode } from '../auth/user.types';
import { FocusTimerService } from './focus-timer.service';

@Injectable({ providedIn: 'root' })
export class FocusAudioService {
  private readonly auth = inject(AuthService);
  private readonly timer = inject(FocusTimerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly player = document.createElement('audio');
  private owner: string | null = null;
  private savedMode: AudioMode | null = null;
  private lastSituation = '';
  private playRequest = 0;

  readonly mode = signal<AudioMode>('focus');
  readonly error = signal('');
  readonly playing = signal(false);
  readonly volume = signal(65);
  private readonly situation = computed(() => {
    const state = this.timer.state();
    return `${this.auth.isAuthenticated()}:${state?.mode ?? ''}:${!!state?.deadline}:${this.mode()}`;
  });

  constructor() {
    this.player.src = '/audio/placeholder.wav';
    this.player.loop = true;
    this.player.preload = 'none';
    this.player.volume = this.volume() / 100;
    this.player.addEventListener('play', () => this.playing.set(true));
    this.player.addEventListener('pause', () => this.playing.set(false));
    this.player.addEventListener('error', () => this.error.set('Audio could not be loaded.'));

    effect(() => {
      const user = this.auth.currentUser();
      const token = this.auth.accessToken;
      if (!user || !token) {
        if (this.owner !== null) {
          this.owner = null;
          this.savedMode = null;
          this.pause();
          this.error.set('');
          this.volume.set(65);
          this.player.volume = 0.65;
        }
        return;
      }
      const owner = `${user.id}:${token}`;
      if (this.owner !== owner || this.savedMode !== user.preferences.audioMode) {
        if (this.owner !== owner) {
          this.pause();
          this.volume.set(65);
          this.player.volume = 0.65;
        }
        this.owner = owner;
        this.savedMode = user.preferences.audioMode;
        this.mode.set(user.preferences.audioMode);
        this.error.set('');
      }
    });

    effect(() => {
      const situation = this.situation();
      if (situation === this.lastSituation) return;
      this.lastSituation = situation;
      const state = this.timer.state();
      const shouldPlay =
        this.auth.isAuthenticated() &&
        !!state?.deadline &&
        this.mode() !== 'mute' &&
        (this.mode() === 'focus' ? state.mode === 'focus' : state.mode !== 'focus');
      untracked(() => {
        if (shouldPlay) void this.play();
        else this.pause();
      });
    });
    this.destroyRef.onDestroy(() => this.pause());
  }

  setMode(mode: AudioMode): void {
    this.mode.set(mode);
    this.error.set('');
  }

  toggle(): void {
    if (this.player.paused) void this.play();
    else this.pause();
  }

  retry(): Promise<boolean> {
    if (this.mode() === 'mute') return Promise.resolve(false);
    if (this.player.error) this.player.load();
    return this.play();
  }

  setVolume(volume: number): void {
    this.volume.set(volume);
    this.player.volume = volume / 100;
  }

  private async play(): Promise<boolean> {
    const request = ++this.playRequest;
    try {
      await this.player.play();
      if (request !== this.playRequest) return false;
      this.error.set('');
      return true;
    } catch {
      if (request === this.playRequest)
        this.error.set('Audio could not start.');
      return false;
    }
  }

  private pause(): void {
    this.playRequest++;
    if (!this.player.paused) this.player.pause();
  }
}
