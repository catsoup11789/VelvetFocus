import express from 'express';
import { errorHandler, notFoundHandler } from './errors.js';
import { isDatabaseReady } from './database.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCategoriesRouter } from './routes/categories.routes.js';
import { createUsersRouter } from './routes/users.routes.js';
import { createSessionsRouter } from './routes/sessions.routes.js';
import { createAnalyticsRouter } from './routes/analytics.routes.js';
import type { PasswordResetService } from './password-reset.service.js';

export function createApp(
  jwtSecret: string,
  passwordResetService?: PasswordResetService,
) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_request, response) => {
    response.status(200).json({ status: 'ok' });
  });

  app.get('/api/ready', (_request, response) => {
    if (!isDatabaseReady()) {
      response.status(503).json({
        status: 'not_ready',
        reason: 'Database connection is not ready.',
      });
      return;
    }

    response.status(200).json({ status: 'ready' });
  });

  app.use('/api/auth', createAuthRouter(jwtSecret, passwordResetService));
  app.use('/api/users', createUsersRouter(jwtSecret));
  app.use('/api/users/categories', createCategoriesRouter(jwtSecret));
  app.use('/api/sessions', createSessionsRouter(jwtSecret));
  app.use('/api/analytics', createAnalyticsRouter(jwtSecret));
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
