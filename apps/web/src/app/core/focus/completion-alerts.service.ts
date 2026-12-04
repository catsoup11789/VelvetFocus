import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class CompletionAlertsService {
  readonly chime = signal(localStorage.getItem('velvetfocus.chime') === 'on');
  readonly notifications = signal(localStorage.getItem('velvetfocus.notifications') === 'on');
  readonly error = signal('');
  private context: AudioContext | null = null;

  async setChime(enabled: boolean): Promise<void> {
    this.error.set('');
    if (enabled) {
      try {
        this.context ??= new AudioContext();
        await this.context.resume();
      } catch {
        this.error.set('The chime could not be enabled in this browser.');
        return;
      }
    }
    this.chime.set(enabled);
    localStorage.setItem('velvetfocus.chime', enabled ? 'on' : 'off');
  }

  async setNotifications(enabled: boolean): Promise<void> {
    this.error.set('');
    if (enabled) {
      if (!('Notification' in window)) {
        this.error.set('Browser notifications are not supported here.');
        return;
      }
      try {
        if (await Notification.requestPermission() !== 'granted') {
          this.error.set('Notifications are blocked. Allow them in your browser settings.');
          this.notifications.set(false);
          localStorage.setItem('velvetfocus.notifications', 'off');
          return;
        }
      } catch {
        this.error.set('Browser notifications could not be enabled.');
        return;
      }
    }
    this.notifications.set(enabled);
    localStorage.setItem('velvetfocus.notifications', enabled ? 'on' : 'off');
  }

  prepare(): void {
    if (this.chime()) void this.setChime(true);
  }

  complete(mode: 'focus' | 'short' | 'long'): void {
    const text = mode === 'focus' ? 'Focus complete. Your break is ready.' : 'Break complete. Your next focus session is ready.';
    if (this.chime()) {
      if (!this.context || this.context.state !== 'running') {
        this.error.set('The completion chime could not play. Enable it again to retry.');
      } else {
        try {
          const oscillator = this.context.createOscillator();
          const gain = this.context.createGain();
          oscillator.frequency.value = 660;
          gain.gain.setValueAtTime(0.08, this.context.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, this.context.currentTime + 0.6);
          oscillator.connect(gain).connect(this.context.destination);
          oscillator.start();
          oscillator.stop(this.context.currentTime + 0.6);
        } catch {
          this.error.set('The completion chime could not play. Enable it again to retry.');
        }
      }
    }
    if (this.notifications()) {
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('VelvetFocus', { body: text });
        } catch {
          this.error.set('The browser could not show the completion notification.');
        }
      } else {
        this.error.set('Completion notifications are blocked. Check your browser settings.');
      }
    }
  }
}
