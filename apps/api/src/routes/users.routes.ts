import { Router } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  createAuthMiddleware,
  getAuthenticatedUserId,
} from '../auth.middleware.js';
import { ApiError } from '../errors.js';
import { supportsTransactions } from '../database.js';
import { Session } from '../models/session.model.js';
import { AUDIO_PREFERENCES, THEMES, User } from '../models/user.model.js';
import { presentUser } from '../user.presenter.js';
import { parseBody } from '../validation.js';

const preferencesSchema = z
  .object({
    focusMinutes: z.number().int().min(1).max(120).optional(),
    shortBreakMinutes: z.number().int().min(1).max(30).optional(),
    longBreakMinutes: z.number().int().min(1).max(60).optional(),
    selectedTrack: z.enum(AUDIO_PREFERENCES).optional(),
    audioMode: z.enum(['focus', 'break', 'mute']).optional(),
    theme: z.enum(THEMES).optional(),
  })
  .strict()
  .refine((preferences) => Object.keys(preferences).length > 0, {
    message: 'Provide at least one preference to update.',
  });
const deleteAccountSchema = z.object({ password: z.string().min(1).max(72) }).strict();

export function createUsersRouter(jwtSecret: string): Router {
  const router = Router();
  router.use(createAuthMiddleware(jwtSecret));

  router.get('/me', async (request, response) => {
    const user = await User.findById(getAuthenticatedUserId(request));
    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Your account could not be found.');
    }

    response.status(200).json({ user: presentUser(user) });
  });

  router.delete('/me', async (request, response) => {
    const { password } = parseBody(deleteAccountSchema, request.body);
    const userId = getAuthenticatedUserId(request);
    const user = await User.findById(userId).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new ApiError(403, 'INVALID_PASSWORD', 'That password isn’t correct. Please try again.');
    }
    if (!(await supportsTransactions())) {
      throw new ApiError(503, 'DELETION_UNAVAILABLE', 'Account deletion isn’t available right now. Please contact the app administrator.');
    }
    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const deleted = await User.deleteOne({ _id: userId, passwordHash: user.passwordHash }, { session: dbSession });
        if (deleted.deletedCount !== 1) {
          throw new ApiError(409, 'ACCOUNT_CHANGED', 'Your account changed. Please sign in again and try deleting it.');
        }
        await Session.deleteMany({ userId }, { session: dbSession });
      });
    } finally {
      await dbSession.endSession();
    }
    response.status(204).end();
  });

  router.put('/preferences', async (request, response) => {
    const body = parseBody(preferencesSchema, request.body);
    const user = await User.findById(getAuthenticatedUserId(request));
    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Your account could not be found.');
    }

    Object.assign(user.preferences, body);
    await user.save();

    response.status(200).json({ user: presentUser(user) });
  });

  return router;
}
