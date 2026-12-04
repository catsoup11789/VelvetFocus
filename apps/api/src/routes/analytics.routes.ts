import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  createAuthMiddleware,
  getAuthenticatedUserId,
} from '../auth.middleware.js';
import { Session } from '../models/session.model.js';
import { parseBody } from '../validation.js';

const querySchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    timezone: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }),
    category: z.string().trim().min(1).max(30).optional(),
  })
  .strict()
  .refine(
    ({ from, to }) => {
      const duration = Date.parse(to) - Date.parse(from);
      return duration > 0 && duration <= 8 * 24 * 60 * 60 * 1000;
    },
    { message: 'Select a date range of at most eight days.' },
  );

export function createAnalyticsRouter(jwtSecret: string): Router {
  const router = Router();
  router.use(createAuthMiddleware(jwtSecret));
  router.get('/summary', async (request, response) => {
    const query = parseBody(querySchema, request.query);
    const from = new Date(query.from);
    const to = new Date(query.to);
    const userId = new Types.ObjectId(getAuthenticatedUserId(request));
    const filter = {
      userId,
      ...(query.category ? { category: query.category } : {}),
    };
    const dayExpression = {
      $dateToString: {
        date: '$completedAt',
        format: '%Y-%m-%d',
        timezone: query.timezone,
      },
    };
    const [groups, streakDays] = await Promise.all([
      Session.aggregate<{
        daily: Array<{ _id: string; minutes: number }>;
        categories: Array<{ _id: string; minutes: number; count: number }>;
        totals: Array<{ minutes: number; count: number }>;
      }>([
        { $match: { ...filter, completedAt: { $gte: from, $lt: to } } },
        {
          $facet: {
            daily: [
              {
                $group: {
                  _id: dayExpression,
                  minutes: { $sum: '$durationMinutes' },
                },
              },
              { $sort: { _id: 1 } },
            ],
            categories: [
              {
                $group: {
                  _id: '$category',
                  minutes: { $sum: '$durationMinutes' },
                  count: { $sum: 1 },
                },
              },
              { $sort: { minutes: -1, _id: 1 } },
            ],
            totals: [
              {
                $group: {
                  _id: null,
                  minutes: { $sum: '$durationMinutes' },
                  count: { $sum: 1 },
                },
              },
            ],
          },
        },
      ]),
      Session.aggregate<{ _id: string }>([
        { $match: { ...filter, completedAt: { $lt: to, $lte: new Date() } } },
        { $group: { _id: dayExpression } },
        { $sort: { _id: -1 } },
      ]),
    ]);
    const result = groups[0];
    const today = localDay(new Date(), query.timezone);
    const lastSelectedDay = localDay(
      new Date(to.getTime() - 1),
      query.timezone,
    );
    const anchor = today < lastSelectedDay ? today : lastSelectedDay;
    const streak = calculateStreak(
      streakDays.map((day) => day._id),
      anchor,
    );
    response.json({
      totalMinutes: result?.totals[0]?.minutes ?? 0,
      sessionCount: result?.totals[0]?.count ?? 0,
      daily: (result?.daily ?? []).map(({ _id, minutes }) => ({
        date: _id,
        minutes,
      })),
      categories: (result?.categories ?? []).map(({ _id, minutes, count }) => ({
        name: _id,
        minutes,
        count,
      })),
      streak,
      streakAsOf: anchor,
    });
  });
  return router;
}

function localDay(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) =>
    parts.find((entry) => entry.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function calculateStreak(days: string[], anchor: string): number {
  const active = new Set(days);
  const cursor = new Date(`${anchor}T00:00:00Z`);
  const key = () => cursor.toISOString().slice(0, 10);
  if (!active.has(key())) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let count = 0;
  while (active.has(key())) {
    count++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return count;
}
