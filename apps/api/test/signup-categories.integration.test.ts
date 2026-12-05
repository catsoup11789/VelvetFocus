import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { DEFAULT_CATEGORIES, User } from '../src/models/user.model.js';

const uri = process.env['TEST_MONGODB_URI'];
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let base: string;

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri, { dbName: `velvetfocus_signup_${randomUUID().replaceAll('-', '')}` });
  server = createApp('signup-categories-secret-at-least-32-characters').listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (!uri) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('signup creates and persists selected starter categories or existing defaults', { skip: !uri }, async () => {
  const cases = [
    { uses: undefined, categories: DEFAULT_CATEGORIES },
    { uses: [], categories: DEFAULT_CATEGORIES },
    { uses: ['work'], categories: ['Projects', 'Meetings', 'Admin'] },
    { uses: ['school'], categories: ['Homework', 'Exam Prep', 'Reading'] },
    { uses: ['personal'], categories: ['Home', 'Hobbies', 'Wellness'] },
    { uses: ['work', 'school', 'personal'], categories: ['Projects', 'Meetings', 'Admin', 'Homework', 'Exam Prep', 'Reading', 'Home', 'Hobbies', 'Wellness'] },
    { uses: ['work', 'work'], categories: ['Projects', 'Meetings', 'Admin'] },
  ];
  for (const [index, item] of cases.entries()) {
    const response = await fetch(`${base}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `signup${index}@example.test`, password: 'a-test-password', uses: item.uses }),
    });
    assert.equal(response.status, 201);
    const data = await response.json() as { token: string; user: { id: string; categories: string[] } };
    assert.deepEqual(data.user.categories, item.categories);
    const profile = await fetch(`${base}/users/me`, { headers: { authorization: `Bearer ${data.token}` } });
    assert.equal(profile.status, 200);
    assert.deepEqual((await profile.json() as { user: { categories: string[] } }).user.categories, item.categories);
    assert.deepEqual((await User.findById(data.user.id))?.categories, item.categories);
  }
});

test('signup rejects invalid use choices', { skip: !uri }, async () => {
  for (const uses of [['unknown'], ['work', 'school', 'personal', 'work'], 'work']) {
    const response = await fetch(`${base}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'invalid@example.test', password: 'a-test-password', uses }),
    });
    assert.equal(response.status, 400);
  }
  assert.equal(await User.countDocuments({ email: 'invalid@example.test' }), 0);
});
