import { z } from 'zod';
import { ApiError } from './errors.js';

export function parseBody<T extends z.ZodType>(
  schema: T,
  body: unknown,
): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'Request'}: ${issue.message}`)
      .join(' ');
    throw new ApiError(400, 'VALIDATION_ERROR', message);
  }

  return parsed.data;
}
