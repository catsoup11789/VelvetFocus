import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import type { Request, RequestHandler } from 'express';
import { ApiError } from './errors.js';
import { User } from './models/user.model.js';

declare global {
  namespace Express {
    interface Request {
      authenticatedUserId?: string;
    }
  }
}

export function createAuthMiddleware(secret: string): RequestHandler {
  return async (request, _response, next) => {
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

    let userId: string;
    try {
      const payload = jwt.verify(token, secret);
      if (typeof payload === 'string' || typeof payload.sub !== 'string' || !Types.ObjectId.isValid(payload.sub)) {
        throw new Error('Token subject is missing.');
      }
      userId = payload.sub;
    } catch {
      next(
        new ApiError(
          401,
          'UNAUTHORIZED',
          'Your session has expired. Sign in again to continue.',
        ),
      );
      return;
    }
    if (!(await User.exists({ _id: userId }))) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Your session has expired. Sign in again to continue.'));
      return;
    }
    request.authenticatedUserId = userId;
    next();
  };
}

export function getAuthenticatedUserId(request: Request): string {
  if (!request.authenticatedUserId) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  }

  return request.authenticatedUserId;
}
