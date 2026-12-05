import { HttpErrorResponse } from '@angular/common/http';
import { AuthStorageError } from './auth/auth.service';

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof AuthStorageError) return error.message;
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'We can’t connect to VelvetFocus right now. Check your connection and try again.';
    }

    const message = error.error?.error?.message;
    if (typeof message === 'string') {
      return message;
    }
  }

  return fallback;
}
