import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import * as jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { Session } from '../src/models/session.model.js';
import { User } from '../src/models/user.model.js';

const uri = process.env['TEST_MONGODB_URI'];
const secret = 'analytics-test-secret-at-least-32-characters';
const userId = new mongoose.Types.ObjectId();
const otherUser = new mongoose.Types.ObjectId();
const token = jwt.sign({ sub: userId.toString() }, secret);
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let base: string;

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri, {
    dbName: `velvetfocus_analytics_${randomUUID().replace(/-/g, '')}`,
  });
  await User.create({ _id: userId, username: 'Test user', email: 'analytics@example.test', passwordHash: 'test-hash' });
  server = createApp(secret).listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/analytics/summary`;
  await Session.insertMany([
    {
      userId,
      taskName: 'Manual',
      category: 'Coding',
      durationMinutes: 30,
      completedAt: new Date('2026-03-08T07:30:00Z'),
      isManual: true,
    },
    {
      userId,
      taskName: 'Timer',
      category: 'Reading',
      durationMinutes: 45,
      completedAt: new Date('2026-03-08T08:30:00Z'),
      isManual: false,
    },
    {
      userId,
      taskName: 'Monday',
      category: 'Coding',
      durationMinutes: 15,
      completedAt: new Date('2026-03-09T14:00:00Z'),
      isManual: true,
    },
    {
      userId: otherUser,
      taskName: 'Private',
      category: 'Coding',
      durationMinutes: 200,
      completedAt: new Date('2026-03-09T14:00:00Z'),
    },
  ]);
});
after(async () => {
  if (!uri) return;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test(
  'aggregates both session types using local days across daylight saving and isolates users',
  { skip: !uri },
  async () => {
    const query = new URLSearchParams({
      from: '2026-03-02T08:00:00Z',
      to: '2026-03-09T07:00:00Z',
      timezone: 'America/Los_Angeles',
    });
    const response = await fetch(`${base}?${query}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    const data = (await response.json()) as {
      totalMinutes: number;
      sessionCount: number;
      daily: Array<{ date: string; minutes: number }>;
      categories: Array<{ name: string; minutes: number }>;
      streak: number;
    };
    assert.equal(data.totalMinutes, 75);
    assert.equal(data.sessionCount, 2);
    assert.deepEqual(data.daily, [
      { date: '2026-03-07', minutes: 30 },
      { date: '2026-03-08', minutes: 45 },
    ]);
    assert.deepEqual(
      data.categories.map(({ name, minutes }) => ({ name, minutes })),
      [
        { name: 'Reading', minutes: 45 },
        { name: 'Coding', minutes: 30 },
      ],
    );
    assert.equal(data.streak, 2);
    query.set('category', 'Coding');
    const filtered = await fetch(`${base}?${query}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(
      ((await filtered.json()) as { totalMinutes: number }).totalMinutes,
      30,
    );
  },
);

test(
  'rejects invalid requests and returns zero for a user with no sessions',
  { skip: !uri },
  async () => {
    const query = new URLSearchParams({
      from: '2026-03-02T08:00:00Z',
      to: '2026-03-09T07:00:00Z',
      timezone: 'UTC',
    });
    assert.equal((await fetch(`${base}?${query}`)).status, 401);
    const emptyUser = new mongoose.Types.ObjectId();
    await User.create({ _id: emptyUser, username: 'Empty user', email: 'empty@example.test', passwordHash: 'test-hash' });
    const emptyToken = jwt.sign({ sub: emptyUser.toString() }, secret);
    const empty = await fetch(`${base}?${query}`, {
      headers: { authorization: `Bearer ${emptyToken}` },
    });
    const data = (await empty.json()) as {
      totalMinutes: number;
      streak: number;
      categories: unknown[];
    };
    assert.equal(data.totalMinutes, 0);
    assert.equal(data.streak, 0);
    assert.deepEqual(data.categories, []);
    query.set('timezone', 'Invalid/Zone');
    assert.equal(
      (
        await fetch(`${base}?${query}`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
      400,
    );
  },
);
