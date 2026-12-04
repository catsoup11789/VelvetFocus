import { Component, input } from '@angular/core';

@Component({
  selector: 'app-live-status',
  template: '<p class="vf-live-status" role="status" aria-live="polite">{{ message() }}</p>',
})
export class LiveStatusComponent {
  readonly message = input('');
}
