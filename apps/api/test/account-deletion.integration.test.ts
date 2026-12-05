import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { Session } from '../src/models/session.model.js';
import { User } from '../src/models/user.model.js';

const uri = process.env['TEST_MONGODB_URI'];
const secret = 'account-deletion-test-secret-at-least-32-characters';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let base: string;
let transactions = false;

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri, { dbName: `velvetfocus_delete_${randomUUID().replaceAll('-', '')}` });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  transactions = !!hello.setName || hello.msg === 'isdbgrid';
  server = createApp(secret).listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (!uri) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('deletion requires authentication and password, isolates data, and prevents new sessions', { skip: !uri }, async () => {
  const password = 'correct-password';
  const hash = await bcrypt.hash(password, 4);
  const user = await User.create({ username: 'River', email: 'river@example.test', passwordHash: hash });
  const other = await User.create({ username: 'Other', email: 'other@example.test', passwordHash: hash });
  const token = jwt.sign({ sub: user.id }, secret);
  const record = { taskName: 'Private task', category: 'Coding', durationMinutes: 25, notes: 'Private notes', completedAt: new Date() };
  await Session.create([{ ...record, userId: user._id }, { ...record, userId: other._id }]);
  const remove = (value: unknown, auth = token) => fetch(`${base}/users/me`, {
    method: 'DELETE', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: JSON.stringify(value),
  });
  assert.equal((await remove({ password }, '')).status, 401);
  assert.equal((await remove({ password: '' })).status, 400);
  assert.equal((await remove({ password: 'wrong-password' })).status, 403);
  assert.ok(await User.exists({ _id: user._id }));
  assert.equal(await Session.countDocuments({ userId: user._id }), 1);
  const deleted = await remove({ password });
  if (!transactions) {
    assert.equal(deleted.status, 503);
    assert.ok(await User.exists({ _id: user._id }));
    assert.equal(await Session.countDocuments({ userId: user._id }), 1);
    return;
  }
  assert.equal(deleted.status, 204);
  assert.equal(await User.exists({ _id: user._id }), null);
  assert.equal(await Session.countDocuments({ userId: user._id }), 0);
  assert.ok(await User.exists({ _id: other._id }));
  assert.equal(await Session.countDocuments({ userId: other._id }), 1);
  assert.equal((await remove({ password })).status, 401);
  assert.equal((await fetch(`${base}/users/me`, { headers: { authorization: `Bearer ${token}` } })).status, 401);
  assert.equal((await fetch(`${base}/sessions`, { headers: { authorization: `Bearer ${token}` } })).status, 401);
  const create = await fetch(`${base}/sessions`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...record, isManual: true }),
  });
  assert.equal(create.status, 401);
  assert.equal(await Session.countDocuments({ userId: user._id }), 0);
});

test('concurrent session saves cannot leave data behind after deletion', { skip: !uri }, async () => {
  if (!transactions) return;
  const user = await User.create({ username: 'Race test', email: 'race@example.test', passwordHash: await bcrypt.hash('password', 4) });
  const token = jwt.sign({ sub: user.id }, secret);
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const save = () => fetch(`${base}/sessions`, {
    method: 'POST', headers,
    body: JSON.stringify({ taskName: 'Focus', category: 'Coding', durationMinutes: 25, notes: '', completedAt: new Date().toISOString(), isManual: true }),
  });
  const requests = Array.from({ length: 20 }, save);
  const deletion = fetch(`${base}/users/me`, { method: 'DELETE', headers, body: JSON.stringify({ password: 'password' }) });
  const [results, deleted] = await Promise.all([Promise.all(requests), deletion]);
  assert.equal(deleted.status, 204);
  assert.ok(results.every((result) => [201, 401].includes(result.status)), results.map((result) => result.status).join(', '));
  assert.equal(await User.exists({ _id: user._id }), null);
  assert.equal(await Session.countDocuments({ userId: user._id }), 0);
});

test('a session deletion failure rolls back the account deletion', { skip: !uri }, async () => {
  if (!transactions) return;
  const user = await User.create({ username: 'Rollback', email: 'rollback@example.test', passwordHash: await bcrypt.hash('password', 4) });
  await Session.create({ userId: user._id, taskName: 'Keep', category: 'Coding', durationMinutes: 25, notes: '', completedAt: new Date() });
  const token = jwt.sign({ sub: user.id }, secret);
  const deletion = mock.method(Session, 'deleteMany', () => { throw new Error('Simulated deletion failure'); });
  try {
    const response = await fetch(`${base}/users/me`, {
      method: 'DELETE', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'password' }),
    });
    assert.equal(response.status, 500);
    assert.ok(await User.exists({ _id: user._id }));
    assert.equal(await Session.countDocuments({ userId: user._id }), 1);
  } finally {
    deletion.mock.restore();
  }
});
