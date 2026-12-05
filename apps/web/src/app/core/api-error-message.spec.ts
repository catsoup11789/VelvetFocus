import { HttpErrorResponse } from '@angular/common/http';
import { apiErrorMessage } from './api-error-message';

describe('apiErrorMessage', () => {
  it('explains how to recover from a network connection failure', () => {
    const error = new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' });

    expect(apiErrorMessage(error, 'Fallback')).toBe('We can’t connect to VelvetFocus right now. Check your connection and try again.');
  });

  it('uses the API message when the server returns a structured error', () => {
    const error = new HttpErrorResponse({
      status: 409,
      error: { error: { message: 'That email is already in use.' } },
    });

    expect(apiErrorMessage(error, 'Fallback')).toBe('That email is already in use.');
  });
});
