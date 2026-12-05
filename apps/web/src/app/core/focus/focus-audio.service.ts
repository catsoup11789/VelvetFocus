import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { AudioMode } from '../auth/user.types';
import { AUDIO_TRACKS, DEFAULT_AUDIO_TRACK, type AudioPreference } from './audio-tracks';
import { FocusTimerService } from './focus-timer.service';

@Injectable({ providedIn: 'root' })
export class FocusAudioService {
  private readonly auth = inject(AuthService);
  private readonly timer = inject(FocusTimerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly player = document.createElement('audio');
  private readonly previewPlayer = document.createElement('audio');
  private owner: string | null = null;
  private savedMode: AudioMode | null = null;
  private savedTrack: AudioPreference | null = null;
  private manualNextFocus = false;
  private lastSituation = '';
  private playRequest = 0;
  private wantsPlayback = false;
  private previewRequest = 0;
  private resumeAfterPreview = false;
  private previewSituationChanged = false;

  readonly mode = signal<AudioMode>('focus');
  readonly track = signal<(typeof AUDIO_TRACKS)[number]['value']>(DEFAULT_AUDIO_TRACK);
  readonly error = signal('');
  readonly playing = signal(false);
  readonly volume = signal(65);
  readonly previewing = signal(false);
  readonly previewError = signal('');
  private readonly situation = computed(() => {
    const state = this.timer.state();
    return `${this.auth.isAuthenticated()}:${state?.mode ?? ''}:${!!state?.deadline}:${this.mode()}`;
  });

  constructor() {
    this.player.src = AUDIO_TRACKS.find((track) => track.value === DEFAULT_AUDIO_TRACK)!.src;
    this.player.loop = true;
    this.player.preload = 'none';
    this.player.volume = this.volume() / 100;
    this.player.addEventListener('play', () => this.playing.set(!this.player.paused));
    this.player.addEventListener('pause', () => this.playing.set(!this.player.paused));
    this.player.addEventListener('error', () => this.error.set('Audio didn’t load.'));
    this.previewPlayer.addEventListener('ended', () => this.stopPreview());
    this.previewPlayer.addEventListener('error', () => {
      if (!this.previewing()) return;
      this.stopPreview();
      this.previewError.set('We couldn’t load the track preview. Try again.');
    });

    effect(() => {
      const user = this.auth.currentUser();
      const token = this.auth.accessToken;
      if (!user || !token) {
        if (this.owner !== null) {
          this.stopPreview(false);
          this.owner = null;
          this.savedMode = null;
          this.savedTrack = null;
          this.pause();
          this.applyTrack(DEFAULT_AUDIO_TRACK);
          this.error.set('');
          this.volume.set(65);
          this.player.volume = 0.65;
        }
        return;
      }
      const owner = `${user.id}:${token}`;
      const ownerChanged = this.owner !== owner;
      if (ownerChanged) {
        this.stopPreview(false);
        this.pause();
        this.volume.set(65);
        this.player.volume = 0.65;
        this.manualNextFocus = false;
      }
      this.owner = owner;
      if (ownerChanged || this.savedMode !== user.preferences.audioMode) {
        this.savedMode = user.preferences.audioMode;
        this.mode.set(user.preferences.audioMode);
        this.error.set('');
      }
      if (ownerChanged || this.savedTrack !== user.preferences.selectedTrack) {
        this.savedTrack = user.preferences.selectedTrack;
        if (this.savedTrack !== 'random') {
          this.manualNextFocus = false;
          this.applyTrack(this.savedTrack);
        } else {
          if (ownerChanged) {
            const saved = sessionStorage.getItem(`velvetfocus.audio.${user.id}`);
            const savedTrack = AUDIO_TRACKS.find((item) => item.value === saved);
            this.applyTrack(savedTrack?.value ?? DEFAULT_AUDIO_TRACK);
            this.manualNextFocus = sessionStorage.getItem(`velvetfocus.audio-manual.${user.id}`) === 'true';
          } else {
            this.manualNextFocus = false;
          }
          this.saveSessionTrack();
        }
      }
    });

    this.timer.newFocusSession.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.savedTrack === 'random' && !this.manualNextFocus) {
        const selected = AUDIO_TRACKS[Math.floor(Math.random() * AUDIO_TRACKS.length)]!;
        this.applyTrack(selected.value);
      }
      this.manualNextFocus = false;
      this.saveSessionTrack();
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
        if (this.previewing()) {
          this.previewSituationChanged = true;
          return;
        }
        if (shouldPlay) void this.play();
        else this.pause();
      });
    });
    this.destroyRef.onDestroy(() => {
      this.stopPreview(false);
      this.pause();
    });
  }

  async preview(value: string): Promise<void> {
    const track = AUDIO_TRACKS.find((item) => item.value === value);
    if (!track) {
      this.previewError.set('This track is not available.');
      return;
    }
    if (this.previewing()) this.stopPreview();
    this.resumeAfterPreview = this.wantsPlayback;
    this.previewSituationChanged = false;
    this.pause();
    this.previewing.set(true);
    this.previewError.set('');
    this.previewPlayer.src = track.src;
    this.previewPlayer.volume = this.player.volume;
    const request = ++this.previewRequest;
    try {
      await this.previewPlayer.play();
    } catch {
      if (request === this.previewRequest) {
        this.stopPreview();
        this.previewError.set('We couldn’t start the track preview. Try again.');
      }
    }
  }

  stopPreview(resume = true): void {
    this.previewError.set('');
    if (!this.previewing()) return;
    this.previewRequest++;
    this.previewPlayer.pause();
    this.previewing.set(false);
    const state = this.timer.state();
    const shouldPlay = this.previewSituationChanged
      ? this.auth.isAuthenticated() && !!state?.deadline && this.mode() !== 'mute' &&
        (this.mode() === 'focus' ? state.mode === 'focus' : state.mode !== 'focus')
      : this.resumeAfterPreview;
    this.resumeAfterPreview = false;
    this.previewSituationChanged = false;
    if (resume && shouldPlay) void this.play();
  }

  setMode(mode: AudioMode): void {
    this.mode.set(mode);
    this.error.set('');
  }

  setTrack(value: string): void {
    if (this.applyTrack(value)) {
      const state = this.timer.state();
      if (state?.mode === 'focus' && !state.started) this.manualNextFocus = true;
      this.saveSessionTrack();
    }
  }

  private applyTrack(value: string): boolean {
    const track = AUDIO_TRACKS.find((item) => item.value === value);
    if (!track) {
      this.error.set('This track is not available.');
      return false;
    }
    if (this.track() === track.value) return true;
    const wasPlaying = this.wantsPlayback;
    this.pause();
    this.track.set(track.value);
    this.player.src = track.src;
    this.error.set('');
    if (wasPlaying) void this.play();
    return true;
  }

  private saveSessionTrack(): void {
    const user = this.auth.currentUser();
    if (!user) return;
    sessionStorage.setItem(`velvetfocus.audio.${user.id}`, this.track());
    sessionStorage.setItem(`velvetfocus.audio-manual.${user.id}`, String(this.manualNextFocus));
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
    this.wantsPlayback = true;
    const request = ++this.playRequest;
    try {
      await this.player.play();
      if (request !== this.playRequest) return false;
      this.error.set('');
      return true;
    } catch {
      if (request === this.playRequest) {
        this.wantsPlayback = false;
        this.error.set('Audio didn’t start.');
      }
      return false;
    }
  }

  private pause(): void {
    this.wantsPlayback = false;
    this.playRequest++;
    if (!this.player.paused) this.player.pause();
  }
}
