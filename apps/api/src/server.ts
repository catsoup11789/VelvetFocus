import 'dotenv/config';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { connectToDatabase, disconnectFromDatabase } from './database.js';
import { createPasswordResetMailer } from './password-reset.mailer.js';
import { createPasswordResetService } from './password-reset.service.js';
import { passwordResetStore } from './password-reset.store.js';

async function startServer(): Promise<void> {
  const config = readConfig(process.env);
  await connectToDatabase(config.mongoUri);

  const passwordResetService = createPasswordResetService(
    passwordResetStore,
    config.smtp ? createPasswordResetMailer(config.smtp) : null,
    config.webAppOrigin,
  );
  const app = createApp(config.jwtSecret, passwordResetService);
  const server = app.listen(config.apiPort, () => {
    console.info(`VelvetFocus API listening on port ${config.apiPort}.`);
  });

  let isShuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`${signal} received; closing the API.`);
    server.close((error) => {
      if (error) {
        console.error('Failed to close the API server cleanly:', error);
        process.exitCode = 1;
      }

      void disconnectFromDatabase().catch((disconnectError: unknown) => {
        console.error(
          'Failed to close the database connection cleanly:',
          disconnectError,
        );
        process.exitCode = 1;
      });
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void startServer().catch((error: unknown) => {
  console.error('Failed to start the VelvetFocus API:', error);
  process.exitCode = 1;
});
