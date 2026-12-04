import { Router } from 'express';
import { z } from 'zod';
import {
  createAuthMiddleware,
  getAuthenticatedUserId,
} from '../auth.middleware.js';
import { ApiError } from '../errors.js';
import { User } from '../models/user.model.js';
import { presentUser } from '../user.presenter.js';
import { parseBody } from '../validation.js';

const categorySchema = z
  .object({ categoryName: z.string().trim().min(1).max(30) })
  .strict();

export function createCategoriesRouter(jwtSecret: string): Router {
  const router = Router();
  router.use(createAuthMiddleware(jwtSecret));

  router.post('/', async (request, response) => {
    const { categoryName } = parseBody(categorySchema, request.body);
    const user = await User.findById(getAuthenticatedUserId(request));
    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Your account could not be found.');
    }

    if (
      user.categories.some(
        (category) => category.toLocaleLowerCase() === categoryName.toLocaleLowerCase(),
      )
    ) {
      throw new ApiError(409, 'CATEGORY_EXISTS', 'That category is already saved.');
    }

    if (user.categories.length >= 20) {
      throw new ApiError(
        400,
        'CATEGORY_LIMIT_REACHED',
        'You can save up to 20 categories. Remove one before adding another.',
      );
    }

    user.categories.push(categoryName);
    await user.save();
    response.status(201).json({ user: presentUser(user) });
  });

  router.delete('/:name', async (request, response) => {
    const categoryName = z.string().trim().min(1).max(30).safeParse(request.params['name']);
    if (!categoryName.success) {
      throw new ApiError(400, 'INVALID_CATEGORY', 'Choose a valid category to remove.');
    }

    const user = await User.findById(getAuthenticatedUserId(request));
    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Your account could not be found.');
    }

    const categoryIndex = user.categories.findIndex(
      (category) =>
        category.toLocaleLowerCase() === categoryName.data.toLocaleLowerCase(),
    );
    if (categoryIndex < 0) {
      throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'That category is no longer saved.');
    }

    user.categories.splice(categoryIndex, 1);
    await user.save();
    response.status(200).json({ user: presentUser(user) });
  });

  return router;
}
