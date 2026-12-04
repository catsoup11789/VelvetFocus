import jwt from 'jsonwebtoken';
import type { Request, RequestHandler } from 'express';
import { ApiError } from './errors.js';

declare global {
  namespace Express {
    interface Request {
      authenticatedUserId?: string;
    }
  }
}

export function createAuthMiddleware(secret: string): RequestHandler {
  return (request, _response, next) => {
    const authorization = request.get('authorization');
    const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) {
      next(
        new ApiError(
          401,
          'UNAUTHORIZED',
          'Sign in to continue.',
        ),
      );
      return;
    }

    try {
      const payload = jwt.verify(token, secret);
      if (typeof payload === 'string' || typeof payload.sub !== 'string') {
        throw new Error('Token subject is missing.');
      }

      request.authenticatedUserId = payload.sub;
      next();
    } catch {
      next(
        new ApiError(
          401,
          'UNAUTHORIZED',
          'Your session has expired. Sign in again to continue.',
        ),
      );
    }
  };
}

export function getAuthenticatedUserId(request: Request): string {
  if (!request.authenticatedUserId) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  }

  return request.authenticatedUserId;
}
