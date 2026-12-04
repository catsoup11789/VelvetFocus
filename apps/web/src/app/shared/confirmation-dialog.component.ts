import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { ConfirmationService } from './confirmation.service';

@Component({
  selector: 'app-confirmation-dialog',
  styleUrl: './confirmation-dialog.css',
  template: `
    <dialog #dialog class="confirmation-dialog" role="alertdialog"
      aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-message"
      (cancel)="cancel($event)">
      @if (confirmations.pending(); as confirmation) {
        <h2 id="confirmation-title">{{ confirmation.title }}</h2>
        <p id="confirmation-message">{{ confirmation.message }}</p>
        <div class="confirmation-actions">
          <button #cancelButton type="button" class="confirmation-cancel" autofocus (click)="respond(false)">Cancel</button>
          <button type="button" class="confirmation-confirm" (click)="respond(true)">{{ confirmation.confirmLabel }}</button>
        </div>
      }
    </dialog>
  `,
})
export class ConfirmationDialogComponent {
  readonly confirmations = inject(ConfirmationService);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');

  constructor() {
    effect(() => {
      const dialog = this.dialog()?.nativeElement;
      const cancelButton = this.cancelButton()?.nativeElement;
      const pending = this.confirmations.pending();
      if (!dialog) return;
      if (pending && cancelButton && !dialog.open) {
        dialog.showModal();
        cancelButton.focus();
      }
      else if (!pending && dialog.open) dialog.close();
    });
  }

  cancel(event: Event): void {
    event.preventDefault();
    this.respond(false);
  }

  respond(confirmed: boolean): void {
    this.dialog()?.nativeElement.close();
    this.confirmations.respond(confirmed);
  }
}
