import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ApiError } from '../errors.js';
import { DEFAULT_CATEGORIES, User } from '../models/user.model.js';
import type { PasswordResetService } from '../password-reset.service.js';
import { presentUser } from '../user.presenter.js';
import { parseBody } from '../validation.js';

const SIGNUP_CATEGORIES = {
  work: ['Projects', 'Meetings', 'Admin'],
  school: ['Homework', 'Exam Prep', 'Reading'],
  personal: ['Home', 'Hobbies', 'Wellness'],
} as const;

const registrationSchema = z
  .object({
    username: z.string().trim().min(3).max(30).optional(),
    email: z
      .string()
      .trim()
      .pipe(z.email())
      .transform((email) => email.toLowerCase()),
    password: z.string().min(6).max(72),
    uses: z.array(z.enum(['work', 'school', 'personal'])).max(3).optional(),
  })
  .strict();

const loginSchema = z
  .object({
    email: z
      .string()
      .trim()
      .pipe(z.email())
      .transform((email) => email.toLowerCase()),
    password: z.string().min(1).max(72),
  })
  .strict();

const passwordResetRequestSchema = z
  .object({
    email: z
      .string()
      .trim()
      .pipe(z.email())
      .transform((email) => email.toLowerCase()),
  })
  .strict();

const passwordResetSchema = z
  .object({
    token: z.string().min(1).max(512),
    password: z.string().min(6).max(72),
  })
  .strict();

export function createAuthRouter(
  jwtSecret: string,
  passwordResetService?: PasswordResetService,
): Router {
  const router = Router();

  router.get('/password-recovery', (_request, response) => {
    response.set('Cache-Control', 'no-store').json({
      available: passwordResetService?.available ?? false,
    });
  });

  router.post('/register', async (request, response) => {
    const body = parseBody(registrationSchema, request.body);
    const derivedUsername = usernameFromEmail(body.email);
    const passwordHash = await bcrypt.hash(body.password, 12);
    const categories = body.uses?.length
      ? [...new Set(body.uses.flatMap((use) => SIGNUP_CATEGORIES[use]))]
      : DEFAULT_CATEGORIES;
    const user = await User.create({
      username: body.username ?? derivedUsername,
      email: body.email,
      passwordHash,
      categories,
    });

    response.status(201).json({
      token: jwt.sign({ sub: user._id.toString() }, jwtSecret, {
        expiresIn: '7d',
      }),
      user: presentUser(user),
    });
  });

  router.post('/login', async (request, response) => {
    const body = parseBody(loginSchema, request.body);
    const user = await User.findOne({ email: body.email }).select(
      '+passwordHash',
    );
    const passwordMatches = user
      ? await bcrypt.compare(body.password, user.passwordHash)
      : false;

    if (!user || !passwordMatches) {
      throw new ApiError(
        401,
        'INVALID_CREDENTIALS',
        'Email or password is incorrect.',
      );
    }

    response.status(200).json({
      token: jwt.sign({ sub: user._id.toString() }, jwtSecret, {
        expiresIn: '7d',
      }),
      user: presentUser(user),
    });
  });

  router.post('/password-reset-requests', async (request, response) => {
    const body = parseBody(passwordResetRequestSchema, request.body);
    if (!passwordResetService) {
      throw new ApiError(
        503,
        'EMAIL_NOT_CONFIGURED',
        'Password recovery is unavailable because email delivery is not configured.',
      );
    }

    await passwordResetService.request(body.email);
    response.status(202).json({
      message:
        'If an account exists for that email address, a reset link will be sent.',
    });
  });

  router.post('/password-resets', async (request, response) => {
    const body = parseBody(passwordResetSchema, request.body);
    if (!passwordResetService) {
      throw new ApiError(
        503,
        'EMAIL_NOT_CONFIGURED',
        'Password recovery is unavailable because email delivery is not configured.',
      );
    }

    await passwordResetService.reset(body.token, body.password);
    response.status(200).json({ message: 'Your password has been reset.' });
  });

  return router;
}

function usernameFromEmail(email: string): string {
  const localPart = email.slice(0, email.indexOf('@')).trim();
  return localPart.length >= 3 ? localPart.slice(0, 30) : 'Member';
}
