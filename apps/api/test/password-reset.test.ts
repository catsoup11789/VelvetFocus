import * as assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import * as bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import {
  createPasswordResetService,
  hashPasswordResetToken,
} from '../src/password-reset.service.js';
import type {
  PasswordResetMailer,
  PasswordResetStore,
} from '../src/password-reset.service.js';

const jwtSecret = 'test-jwt-secret-with-at-least-32-characters';
const knownEmail = 'river@example.test';
const fixedNow = new Date('2026-03-01T12:00:00.000Z');
let storedTokenHash: string | null = null;
let storedTokenExpiry: Date | null = null;
let savedPasswordHash: string | null = null;
let sentLinks: string[] = [];
let serviceNow = fixedNow;
let baseUrl: string;
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

const store: PasswordResetStore = {
  async findUserIdByEmail(email) {
    return email === knownEmail ? 'user-1' : null;
  },
  async saveToken(_userId, tokenHash, expiresAt) {
    storedTokenHash = tokenHash;
    storedTokenExpiry = expiresAt;
  },
  async updatePassword(tokenHash, now, passwordHash) {
    if (
      tokenHash !== storedTokenHash ||
      !storedTokenExpiry ||
      storedTokenExpiry <= now
    ) {
      return false;
    }

    savedPasswordHash = passwordHash;
    storedTokenHash = null;
    storedTokenExpiry = null;
    return true;
  },
};

const mailer: PasswordResetMailer = {
  async sendResetLink(_email, link) {
    sentLinks.push(link);
  },
};

const passwordResetService = createPasswordResetService(
  store,
  mailer,
  'http://localhost:4200',
  () => serviceNow,
);

before(async () => {
  storedTokenHash = null;
  storedTokenExpiry = null;
  savedPasswordHash = null;
  sentLinks = [];
  serviceNow = fixedNow;
  const app = createApp(jwtSecret, passwordResetService);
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

test('reset requests return the same response for known and unknown accounts', async () => {
  const knownResponse = await requestReset(knownEmail);
  const unknownResponse = await requestReset('unknown@example.test');
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(knownResponse.status, 202);
  assert.equal(unknownResponse.status, 202);
  assert.deepEqual(await knownResponse.json(), await unknownResponse.json());
  assert.equal(sentLinks.length, 1);
  assert.equal(
    storedTokenHash,
    hashPasswordResetToken(new URL(sentLinks[0]!).searchParams.get('token')!),
  );
  assert.notEqual(
    storedTokenHash,
    new URL(sentLinks[0]!).searchParams.get('token'),
  );
  assert.equal(
    storedTokenExpiry?.getTime(),
    fixedNow.getTime() + 60 * 60 * 1000,
  );
});

test('recovery availability reflects whether email delivery is configured', async () => {
  const configured = await fetch(`${baseUrl}/api/auth/password-recovery`);
  assert.equal(configured.status, 200);
  assert.equal(configured.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await configured.json(), { available: true });

  const unconfigured = createApp(jwtSecret, createPasswordResetService(store, null, 'http://localhost:4200')).listen(0);
  await new Promise<void>((resolve) => unconfigured.once('listening', resolve));
  try {
    const address = unconfigured.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/password-recovery`);
    assert.deepEqual(await response.json(), { available: false });
    const request = await fetch(`http://127.0.0.1:${address.port}/api/auth/password-reset-requests`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: knownEmail }),
    });
    assert.equal(request.status, 503);
  } finally {
    await new Promise<void>((resolve, reject) => unconfigured.close((error) => error ? reject(error) : resolve()));
  }
});

test('a valid reset link updates the password and can only be used once', async () => {
  const token = new URL(sentLinks[0]!).searchParams.get('token')!;
  const response = await fetch(`${baseUrl}/api/auth/password-resets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, password: 'a-new-password' }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    message: 'Your password has been reset.',
  });
  assert.ok(savedPasswordHash);
  assert.equal(await bcrypt.compare('a-new-password', savedPasswordHash), true);

  const secondUse = await fetch(`${baseUrl}/api/auth/password-resets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, password: 'another-password' }),
  });
  assert.equal(secondUse.status, 400);
  assert.equal(storedTokenHash, null);
});

test('existing reset links can be used after email delivery is disabled', async () => {
  const token = 'previously-issued-token';
  storedTokenHash = hashPasswordResetToken(token);
  storedTokenExpiry = new Date(fixedNow.getTime() + 60_000);
  const service = createPasswordResetService(store, null, 'http://localhost:4200', () => fixedNow);
  await service.reset(token, 'another-new-password');
  assert.ok(savedPasswordHash);
  assert.equal(await bcrypt.compare('another-new-password', savedPasswordHash), true);
});

test('an expired reset link is rejected', async () => {
  await requestReset(knownEmail);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const token = new URL(sentLinks.at(-1)!).searchParams.get('token')!;
  const previousPasswordHash = savedPasswordHash;
  serviceNow = new Date(fixedNow.getTime() + 2 * 60 * 60 * 1000);

  const response = await fetch(`${baseUrl}/api/auth/password-resets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, password: 'a-new-password' }),
  });

  assert.equal(response.status, 400);
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    'INVALID_OR_EXPIRED_RESET_TOKEN',
  );
  assert.equal(savedPasswordHash, previousPasswordHash);
});

test('password recovery reports an unavailable service when SMTP is not configured', async () => {
  const app = createApp(jwtSecret);
  const unconfiguredServer = app.listen(0);
  await new Promise<void>((resolve) =>
    unconfiguredServer.once('listening', resolve),
  );
  const address = unconfiguredServer.address() as AddressInfo;

  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/auth/password-reset-requests`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: knownEmail }),
      },
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'EMAIL_NOT_CONFIGURED',
        message:
          'Password recovery is unavailable because email delivery is not configured.',
      },
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      unconfiguredServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

async function requestReset(email: string): Promise<Response> {
  return fetch(`${baseUrl}/api/auth/password-reset-requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}
