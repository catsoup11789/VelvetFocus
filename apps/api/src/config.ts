export interface AppConfig {
  apiPort: number;
  mongoUri: string;
}

export function readConfig(environment: NodeJS.ProcessEnv): AppConfig {
  const apiPort = Number(environment['API_PORT'] ?? 3000);
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
    throw new Error('API_PORT must be an integer between 1 and 65535.');
  }

  const mongoUri = environment['MONGODB_URI']?.trim();
  if (!mongoUri) {
    throw new Error('MONGODB_URI must be set before starting the API.');
  }

  return { apiPort, mongoUri };
}
