import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const notFoundHandler: RequestHandler = (_request, response) => {
  response.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested API route was not found.',
    },
  });
};

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    response.status(error.statusCode).json({
      error: { code: error.code, message: error.message },
    });
    return;
  }

  if (isMalformedJsonError(error)) {
    response.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'The request body must contain valid JSON.',
      },
    });
    return;
  }

  if (isPayloadTooLargeError(error)) {
    response.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'The request body is too large.',
      },
    });
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    response.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Please check the submitted information and try again.',
      },
    });
    return;
  }

  if (isDuplicateKeyError(error)) {
    response.status(409).json({
      error: {
        code: 'DUPLICATE_VALUE',
        message: 'An account with that email address already exists.',
      },
    });
    return;
  }

  console.error('Unhandled API error:', error);
  response.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'The request could not be completed.',
    },
  });
};

function isMalformedJsonError(
  error: unknown,
): error is SyntaxError & { status: number } {
  return (
    error instanceof SyntaxError &&
    'status' in error &&
    error.status === 400 &&
    'body' in error
  );
}

function isPayloadTooLargeError(
  error: unknown,
): error is Error & { type: 'entity.too.large' } {
  return (
    error instanceof Error &&
    'type' in error &&
    error.type === 'entity.too.large'
  );
}

function isDuplicateKeyError(
  error: unknown,
): error is Error & { code: number } {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === 11000
  );
}
