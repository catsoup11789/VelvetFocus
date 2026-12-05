import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('displays a confirmation for four seconds', () => {
    const toast = TestBed.inject(ToastService);
    toast.show('Task cleared.');
    vi.advanceTimersByTime(3999);
    expect(toast.message()).toBe('Task cleared.');
    vi.advanceTimersByTime(1);
    expect(toast.message()).toBe('');
  });

  it('restarts the timer when a new confirmation arrives', () => {
    const toast = TestBed.inject(ToastService);
    toast.show('First');
    vi.advanceTimersByTime(3000);
    toast.show('Second');
    vi.advanceTimersByTime(3999);
    expect(toast.message()).toBe('Second');
    vi.advanceTimersByTime(1);
    expect(toast.message()).toBe('');
  });

  it('can pause and dismiss a toast', () => {
    const toast = TestBed.inject(ToastService);
    toast.show('Saved', 'Your changes have been saved.');
    toast.pause();
    vi.advanceTimersByTime(8000);
    expect(toast.message()).toBe('Saved');
    expect(toast.description()).toBe('Your changes have been saved.');
    toast.resume();
    vi.advanceTimersByTime(3999);
    expect(toast.message()).toBe('Saved');
    toast.dismiss();
    expect(toast.message()).toBe('');
    expect(toast.description()).toBe('');
  });
});
