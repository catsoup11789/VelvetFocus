import { HttpErrorResponse } from '@angular/common/http';

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'We can’t reach VelvetFocus right now. Check that the app and API are running, then try again.';
    }

    const message = error.error?.error?.message;
    if (typeof message === 'string') {
      return message;
    }
  }

  return fallback;
}
