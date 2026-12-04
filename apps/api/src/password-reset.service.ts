import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ApiError } from './errors.js';

const TOKEN_TTL_MILLISECONDS = 60 * 60 * 1000;

export interface PasswordResetStore {
  findUserIdByEmail(email: string): Promise<string | null>;
  saveToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  updatePassword(
    tokenHash: string,
    now: Date,
    passwordHash: string,
  ): Promise<boolean>;
}

export interface PasswordResetMailer {
  sendResetLink(email: string, link: string): Promise<void>;
}

export interface PasswordResetService {
  readonly available: boolean;
  request(email: string): Promise<void>;
  reset(token: string, password: string): Promise<void>;
}

export function createPasswordResetService(
  store: PasswordResetStore,
  mailer: PasswordResetMailer | null,
  webAppOrigin: string,
  now: () => Date = () => new Date(),
): PasswordResetService {
  return {
    available: !!mailer,
    async request(email) {
      if (!mailer) {
        throw new ApiError(
          503,
          'EMAIL_NOT_CONFIGURED',
          'Password recovery is unavailable because email delivery is not configured.',
        );
      }

      const userId = await store.findUserIdByEmail(email);
      if (!userId) return;

      const token = randomBytes(32).toString('hex');
      await store.saveToken(
        userId,
        hashToken(token),
        new Date(now().getTime() + TOKEN_TTL_MILLISECONDS),
      );

      const link = new URL('/auth/reset-password', webAppOrigin);
      link.searchParams.set('token', token);
      // Keep SMTP latency out of the response to avoid account-enumeration timing.
      setImmediate(() => {
        void Promise.resolve()
          .then(() => mailer.sendResetLink(email, link.toString()))
          .catch((error: unknown) => {
            const errorCode = smtpErrorCode(error);
            console.error(
              `Password reset email delivery failed (${errorCode}).`,
            );
          });
      });
    },

    async reset(token, password) {
      const passwordHash = await bcrypt.hash(password, 12);
      const updated = await store.updatePassword(
        hashToken(token),
        now(),
        passwordHash,
      );
      if (!updated) {
        throw new ApiError(
          400,
          'INVALID_OR_EXPIRED_RESET_TOKEN',
          'This reset link is invalid or has expired. Request a new link and try again.',
        );
      }
    },
  };
}

export function hashPasswordResetToken(token: string): string {
  return hashToken(token);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function smtpErrorCode(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return error instanceof Error ? error.name : 'UnknownError';
}
