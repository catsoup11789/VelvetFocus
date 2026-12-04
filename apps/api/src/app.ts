import express from 'express';
import { errorHandler, notFoundHandler } from './errors.js';
import { isDatabaseReady } from './database.js';

export const app = express();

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

app.use('/api', notFoundHandler);
app.use(errorHandler);
