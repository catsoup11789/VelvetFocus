export interface AppConfig {
  apiPort: number;
  mongoUri: string;
  jwtSecret: string;
  smtp: SmtpConfig | null;
  webAppOrigin: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

export function readConfig(environment: NodeJS.ProcessEnv): AppConfig {
  const apiPort = Number(environment['PORT'] ?? environment['API_PORT'] ?? 3000);
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
    throw new Error('PORT or API_PORT must be an integer between 1 and 65535.');
  }

  const mongoUri = environment['MONGODB_URI']?.trim();
  if (!mongoUri) {
    throw new Error('MONGODB_URI must be set before starting the API.');
  }

  const jwtSecret = environment['AUTH_JWT_SECRET'];
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('AUTH_JWT_SECRET must contain at least 32 characters.');
  }
  if (
    environment['NODE_ENV'] === 'production' &&
    jwtSecret === 'replace-this-with-a-random-secret-at-least-32-characters'
  ) {
    throw new Error('AUTH_JWT_SECRET must not use the example value in production.');
  }

  const webAppOrigin = readWebAppOrigin(environment['WEB_APP_ORIGIN']);
  if (
    environment['NODE_ENV'] === 'production' &&
    (!environment['WEB_APP_ORIGIN']?.trim() || !webAppOrigin.startsWith('https://'))
  ) {
    throw new Error('WEB_APP_ORIGIN must be an explicit HTTPS origin in production.');
  }
  const smtpPassword = environment['SMTP_PASSWORD'];
  const smtp = smtpPassword?.trim()
    ? readSmtpConfig(environment, smtpPassword)
    : null;

  return { apiPort, mongoUri, jwtSecret, smtp, webAppOrigin };
}

function readSmtpConfig(
  environment: NodeJS.ProcessEnv,
  password: string,
): SmtpConfig {
  const port = Number(environment['SMTP_PORT'] ?? 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be an integer between 1 and 65535.');
  }

  const secureValue =
    environment['SMTP_SECURE']?.trim().toLowerCase() ?? 'true';
  if (secureValue !== 'true' && secureValue !== 'false') {
    throw new Error('SMTP_SECURE must be either true or false.');
  }

  const host = environment['SMTP_HOST']?.trim();
  const user = environment['SMTP_USER']?.trim();
  const from = environment['SMTP_FROM']?.trim() || user;
  if (!host || !user || !from) {
    throw new Error('SMTP_HOST and SMTP_USER must be set when SMTP_PASSWORD is configured.');
  }

  return { host, port, secure: secureValue === 'true', user, password, from };
}

function readWebAppOrigin(value: string | undefined): string {
  const originValue = value?.trim() || 'http://localhost:4200';
  let url: URL;
  try {
    url = new URL(originValue);
  } catch {
    throw new Error('WEB_APP_ORIGIN must be a valid web application origin.');
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.origin !== originValue.replace(/\/$/, '')
  ) {
    throw new Error(
      'WEB_APP_ORIGIN must contain only an HTTP or HTTPS origin.',
    );
  }
  return url.origin;
}
