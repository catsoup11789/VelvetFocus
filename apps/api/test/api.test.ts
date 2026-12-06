import * as assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import * as jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

const jwtSecret = 'test-jwt-secret-with-at-least-32-characters';
const app = createApp(jwtSecret);
let server: ReturnType<typeof app.listen>;
let baseUrl: string;

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test('health endpoint reports the API is alive', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('readiness endpoint reports an unavailable database', async () => {
  const response = await fetch(`${baseUrl}/api/ready`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: 'not_ready',
    reason: 'Database connection is not ready.',
  });
});

test('unknown API routes return a clear not-found error', async () => {
  const response = await fetch(`${baseUrl}/api/missing`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'NOT_FOUND',
      message: 'The requested API route was not found.',
    },
  });
});

test('category routes use the plural users prefix and require sign-in', async () => {
  for (const [method, path] of [
    ['POST', '/api/users/categories'],
    ['DELETE', '/api/users/categories/Reading'],
  ]) {
    const response = await fetch(`${baseUrl}${path}`, { method });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: { code: 'UNAUTHORIZED', message: 'Sign in to continue.' },
    });
  }
});

test('malformed JSON receives a client error with a useful message', async () => {
  const response = await fetch(`${baseUrl}/api/example`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'INVALID_JSON',
      message: 'The request body must contain valid JSON.',
    },
  });
});

test('request bodies exceeding the configured limit receive a clear error', async () => {
  const response = await fetch(`${baseUrl}/api/example`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(33 * 1024) }),
  });
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'PAYLOAD_TOO_LARGE',
      message: 'The request body is too large.',
    },
  });
});

test('protected routes reject malformed, expired, and invalid-subject tokens', async () => {
  const tokens = [
    'not-a-token',
    jwt.sign({ sub: 'not-an-object-id' }, jwtSecret),
    jwt.sign({ data: 'no subject' }, jwtSecret),
    jwt.sign({ sub: '0123456789abcdef01234567' }, jwtSecret, { expiresIn: -1 }),
    jwt.sign({ sub: '0123456789abcdef01234567' }, 'a-different-secret'),
  ];
  for (const token of tokens) {
    const response = await fetch(`${baseUrl}/api/users/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: { code: 'UNAUTHORIZED', message: 'Your session has expired. Sign in again to continue.' },
    });
  }
});

test('authentication endpoints reject invalid email addresses', async () => {
  for (const path of ['register', 'login', 'password-reset-requests']) {
    const response = await fetch(`${baseUrl}/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', ...(path === 'password-reset-requests' ? {} : { password: 'password' }) }),
    });
    assert.equal(response.status, 400);
    const body = await response.json() as { error: { code: string; message: string } };
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.match(body.error.message, /email/i);
  }
});

test('API configuration rejects a missing MongoDB URI', () => {
  assert.throws(
    () =>
      readConfig({
        API_PORT: '3000',
        AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
      }),
    /MONGODB_URI must be set/,
  );
});

test('hosting PORT takes precedence over API_PORT and rejects invalid ports', () => {
  const config = {
    MONGODB_URI: 'mongodb://127.0.0.1:27017/velvetfocus',
    AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
  };
  assert.equal(readConfig(config).apiPort, 3000);
  assert.equal(readConfig({ ...config, API_PORT: '3100' }).apiPort, 3100);
  assert.equal(readConfig({ ...config, API_PORT: '3100', PORT: '4201' }).apiPort, 4201);
  for (const port of ['', '0', '-1', '65536', '3.5', 'invalid']) {
    assert.throws(() => readConfig({ ...config, PORT: port }), /PORT or API_PORT/);
    assert.throws(() => readConfig({ ...config, API_PORT: port }), /PORT or API_PORT/);
  }
});

test('production requires a non-example secret and an explicit HTTPS web origin', () => {
  const config = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/velvetfocus',
    AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
    WEB_APP_ORIGIN: 'https://app.example.test',
  };
  assert.throws(() => readConfig({ ...config, AUTH_JWT_SECRET: 'replace-this-with-a-random-secret-at-least-32-characters' }), /example value/);
  assert.throws(() => readConfig({ ...config, WEB_APP_ORIGIN: undefined }), /explicit HTTPS/);
  assert.throws(() => readConfig({ ...config, WEB_APP_ORIGIN: 'http://example.test' }), /explicit HTTPS/);
  assert.equal(readConfig(config).webAppOrigin, 'https://app.example.test');
});

test('password recovery stays disabled until an SMTP password is configured', () => {
  const config = readConfig({
    API_PORT: '3000',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/velvetfocus',
    AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
  });

  assert.equal(config.smtp, null);
  assert.equal(config.webAppOrigin, 'http://localhost:4200');
});

test('SMTP requires an explicit host and user when a password is configured', () => {
  assert.throws(
    () => readConfig({
      MONGODB_URI: 'mongodb://127.0.0.1:27017/velvetfocus',
      AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
      SMTP_PASSWORD: 'local-test-password',
    }),
    /SMTP_HOST and SMTP_USER must be set/,
  );
});

test('API configuration reads the supplied SMTP settings', () => {
  const config = readConfig({
    API_PORT: '3000',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/velvetfocus',
    AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'sender@example.test',
    SMTP_PASSWORD: 'local-test-password',
    SMTP_FROM: 'sender@example.test',
  });

  assert.deepEqual(config.smtp, {
    host: 'smtp.example.test',
    port: 465,
    secure: true,
    user: 'sender@example.test',
    password: 'local-test-password',
    from: 'sender@example.test',
  });
});
