import { AnimationCallbackEvent, Component, inject } from '@angular/core';
import { ToastService } from './toast.service';

@Component({
  selector: 'app-toast',
  styleUrl: './toast.css',
  template: `
    <div class="toast-region">
      @if (toast.message(); as message) {
        <div class="toast" (animate.leave)="leave($event)" (focusin)="toast.pause()" (focusout)="toast.resume()">
          <span class="toast-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7" /></svg>
          </span>
          <div class="toast-copy" role="status" aria-live="polite" aria-atomic="true">
            <p class="toast-title">{{ message }}</p>
            @if (toast.description(); as description) {
              <p class="toast-description">{{ description }}</p>
            }
          </div>
          <button type="button" class="toast-dismiss" aria-label="Dismiss notification" (click)="toast.dismiss()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" /></svg>
          </button>
        </div>
      }
    </div>
  `,
})
export class ToastComponent {
  readonly toast = inject(ToastService);

  leave({ target, animationComplete }: AnimationCallbackEvent): void {
    target.setAttribute('inert', '');
    target.setAttribute('aria-hidden', 'true');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      animationComplete();
      return;
    }

    const start = getComputedStyle(target).transform;
    target.classList.add('toast-leaving');
    const animation = target.animate(
      [{ transform: start }, { transform: 'translateY(0.5rem)' }],
      { duration: 180, easing: 'ease-in', fill: 'forwards' },
    );
    animation.onfinish = animationComplete;
    animation.oncancel = animationComplete;
  }
}
