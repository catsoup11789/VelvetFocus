import { Router } from "express";
import mongoose, { Types, type ClientSession, type FilterQuery } from "mongoose";
import { z } from "zod";
import {
  createAuthMiddleware,
  getAuthenticatedUserId,
} from "../auth.middleware.js";
import { ApiError } from "../errors.js";
import { supportsTransactions } from "../database.js";
import { Session, type SessionShape } from "../models/session.model.js";
import { User } from "../models/user.model.js";
import { parseBody } from "../validation.js";

const sessionFields = z.object({
  taskName: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(30),
  durationMinutes: z.number().int().min(1).max(240),
  notes: z.string().trim().max(500),
  completedAt: z.iso
    .datetime({ offset: true })
    .refine((value) => !Number.isNaN(Date.parse(value))),
});
const createSchema = sessionFields
  .extend({
    isManual: z.boolean().default(true),
    completionId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
  })
  .strict()
  .refine((value) => !value.completionId || !value.isManual, {
    message: "A completion ID is only valid for a timer session.",
  });
const updateSchema = sessionFields
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const querySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    category: z.string().trim().max(30).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(8),
    sortBy: z.enum(["completedAt", "taskName", "category", "durationMinutes"]).default("completedAt"),
    sortDirection: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict()
  .refine(
    (value) =>
      !value.from || !value.to || Date.parse(value.from) < Date.parse(value.to),
    {
      message: "The end date must be after the start date.",
    },
  );

export function createSessionsRouter(jwtSecret: string): Router {
  const router = Router();
  router.use(createAuthMiddleware(jwtSecret));

  router.get("/", async (request, response) => {
    const query = parseBody(querySchema, request.query);
    const filter: FilterQuery<SessionShape> = {
      userId: new Types.ObjectId(getAuthenticatedUserId(request)),
    };
    if (query.q)
      filter.taskName = { $regex: escapeRegex(query.q), $options: "i" };
    const textSort = query.sortBy === "taskName" || query.sortBy === "category";
    // Regex remains case-sensitive even when the sort uses case-insensitive collation.
    if (query.category)
      filter.category = textSort
        ? { $regex: `^${escapeRegex(query.category)}\\z` }
        : query.category;
    if (query.from || query.to) {
      filter.completedAt = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lt: new Date(query.to) } : {}),
      };
    }

    const [sessions, totals, categories] = await Promise.all([
      Session.find(filter)
        .sort({ [query.sortBy]: query.sortDirection === "asc" ? 1 : -1, _id: -1 })
        .collation(textSort ? { locale: "en", strength: 2 } : { locale: "simple" })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
      Session.aggregate<{ count: number; minutes: number }>([
        { $match: filter },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            minutes: { $sum: "$durationMinutes" },
          },
        },
      ]),
      Session.distinct("category", { userId: filter.userId }),
    ]);
    response.json({
      sessions: sessions.map(presentSession),
      total: totals[0]?.count ?? 0,
      totalMinutes: totals[0]?.minutes ?? 0,
      page: query.page,
      limit: query.limit,
      categories,
    });
  });

  router.post("/", async (request, response) => {
    const body = parseBody(createSchema, request.body);
    const { completionId, ...fields } = body;
    const userId = getAuthenticatedUserId(request);
    const create = async (dbSession?: ClientSession) => {
      const owner = await User.updateOne(
        { _id: userId },
        { $inc: { sessionWriteVersion: 1 } },
        { session: dbSession },
      );
      if (!owner.matchedCount) throw new ApiError(401, "UNAUTHORIZED", "Your session has expired. Sign in again to continue.");
      if (completionId) {
        const existing = await Session.findOne({ _id: completionId, userId, isManual: false }).session(dbSession ?? null);
        if (existing) return { session: existing, created: false };
      }
      const [session] = await Session.create([{
        ...fields,
        ...(completionId ? { _id: new Types.ObjectId(completionId) } : {}),
        userId,
        completedAt: new Date(body.completedAt),
      }], { session: dbSession });
      return { session: session!, created: true };
    };
    try {
      let result: Awaited<ReturnType<typeof create>>;
      if (await supportsTransactions()) {
        const dbSession = await mongoose.startSession();
        try {
          result = await dbSession.withTransaction(() => create(dbSession));
        } finally {
          await dbSession.endSession();
        }
      } else {
        result = await create();
      }
      response.status(result.created ? 201 : 200).json({ session: presentSession(result.session) });
    } catch (error: unknown) {
      if (
        completionId &&
        error instanceof Error &&
        "code" in error &&
        error.code === 11000
      ) {
        const existing = await Session.findOne({
          _id: completionId,
          userId,
          isManual: false,
        });
        if (existing) {
          response.status(200).json({ session: presentSession(existing) });
          return;
        }
        throw new ApiError(
          409,
          "SESSION_CONFLICT",
          "This session could not be saved.",
        );
      }
      throw error;
    }
  });

  router.get("/:id", async (request, response) => {
    const session = await Session.findOne(
      ownedFilter(request.params.id, getAuthenticatedUserId(request)),
    );
    if (!session) throw notFound();
    response.json({ session: presentSession(session) });
  });

  router.patch("/:id", async (request, response) => {
    const body = parseBody(updateSchema, request.body);
    const session = await Session.findOneAndUpdate(
      ownedFilter(request.params.id, getAuthenticatedUserId(request)),
      {
        $set: {
          ...body,
          ...(body.completedAt
            ? { completedAt: new Date(body.completedAt) }
            : {}),
        },
      },
      { new: true, runValidators: true },
    );
    if (!session) throw notFound();
    response.json({ session: presentSession(session) });
  });

  router.delete("/:id", async (request, response) => {
    const session = await Session.findOneAndDelete(
      ownedFilter(request.params.id, getAuthenticatedUserId(request)),
    );
    if (!session) throw notFound();
    response.status(204).end();
  });
  return router;
}

function ownedFilter(id: string, userId: string): FilterQuery<SessionShape> {
  if (!Types.ObjectId.isValid(id)) throw notFound();
  return { _id: id, userId };
}

function notFound(): ApiError {
  return new ApiError(
    404,
    "SESSION_NOT_FOUND",
    "This session could not be found.",
  );
}

function presentSession(session: SessionShape & { _id: Types.ObjectId }) {
  return {
    id: session._id.toString(),
    taskName: session.taskName,
    category: session.category,
    durationMinutes: session.durationMinutes,
    notes: session.notes,
    isManual: session.isManual,
    completedAt: session.completedAt.toISOString(),
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
