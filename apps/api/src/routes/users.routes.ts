import { Router } from 'express';
import { z } from 'zod';
import {
  createAuthMiddleware,
  getAuthenticatedUserId,
} from '../auth.middleware.js';
import { ApiError } from '../errors.js';
import { AUDIO_PREFERENCES, User } from '../models/user.model.js';
import { presentUser } from '../user.presenter.js';
import { parseBody } from '../validation.js';

const preferencesSchema = z
  .object({
    focusMinutes: z.number().int().min(1).max(120).optional(),
    shortBreakMinutes: z.number().int().min(1).max(30).optional(),
    longBreakMinutes: z.number().int().min(1).max(60).optional(),
    selectedTrack: z.enum(AUDIO_PREFERENCES).optional(),
    audioMode: z.enum(['focus', 'break', 'mute']).optional(),
  })
  .strict()
  .refine((preferences) => Object.keys(preferences).length > 0, {
    message: 'Provide at least one preference to update.',
  });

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
