import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { AUDIO_PREFERENCES, AUDIO_TRACKS, THEMES, User } from '../src/models/user.model.js';
import { AUDIO_TRACKS as WEB_TRACKS } from '../../web/src/app/core/focus/audio-tracks.js';
import { THEMES as WEB_THEMES } from '../../web/src/app/core/theme.js';

const uri = process.env['TEST_MONGODB_URI'];
const secret = 'audio-preferences-test-secret-at-least-32-characters';
const userId = new mongoose.Types.ObjectId();
const token = jwt.sign({ sub: userId.toString() }, secret);
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let base: string;

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri, { dbName: `velvetfocus_audio_${randomUUID().replaceAll('-', '')}` });
  await User.create({ _id: userId, username: 'Listener', email: 'listener@example.test', passwordHash: 'test-hash' });
  server = createApp(secret).listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/users`;
});

after(async () => {
  if (!uri) return;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('audio catalog matches the frontend and supports persisted preferences', { skip: !uri }, async () => {
  assert.deepEqual([...AUDIO_TRACKS], WEB_TRACKS.map((track) => track.value));
  for (const track of AUDIO_PREFERENCES) {
    const response = await fetch(`${base}/preferences`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ selectedTrack: track }),
    });
    assert.equal(response.status, 200);
    const data = await response.json() as { user: { preferences: { selectedTrack: string } } };
    assert.equal(data.user.preferences.selectedTrack, track);
  }
  const invalid = await fetch(`${base}/preferences`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ selectedTrack: '../invalid' }),
  });
  assert.equal(invalid.status, 400);
  const response = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${token}` } });
  const data = await response.json() as { user: { preferences: { selectedTrack: string } } };
  assert.equal(data.user.preferences.selectedTrack, 'rain-off-the-neon-signs');
});

test('new accounts default to random and can save the random preference', { skip: !uri }, async () => {
  const fresh = new User({ username: 'NewListener', email: 'new@example.test', passwordHash: 'test-hash' });
  assert.equal(fresh.preferences.selectedTrack, 'random');
  const response = await fetch(`${base}/preferences`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ selectedTrack: 'random' }),
  });
  assert.equal(response.status, 200);
  const data = await response.json() as { user: { preferences: { selectedTrack: string } } };
  assert.equal(data.user.preferences.selectedTrack, 'random');
});

test('legacy temporary track is presented as the new default', { skip: !uri }, async () => {
  await User.updateOne({ _id: userId }, { $set: { 'preferences.selectedTrack': 'midnight-study' } });
  const response = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${token}` } });
  const data = await response.json() as { user: { preferences: { selectedTrack: string } } };
  assert.equal(data.user.preferences.selectedTrack, 'chapter-by-lamplight');
  const update = await fetch(`${base}/preferences`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ audioMode: 'mute' }),
  });
  assert.equal(update.status, 200);
  const updated = await update.json() as { user: { preferences: { selectedTrack: string } } };
  assert.equal(updated.user.preferences.selectedTrack, 'chapter-by-lamplight');
  const stored = await User.findById(userId);
  assert.equal(stored?.preferences.audioMode, 'mute');
});

test('themes default for existing accounts and persist across requests', { skip: !uri }, async () => {
  assert.deepEqual([...THEMES], WEB_THEMES.map((theme) => theme.value));
  const fresh = new User({ username: 'NewUser', email: 'new-theme@example.test', passwordHash: 'test-hash' });
  assert.equal(fresh.preferences.theme, 'dark');
  await User.updateOne({ _id: userId }, { $unset: { 'preferences.theme': 1 } });
  const getProfile = () => fetch(`${base}/me`, { headers: { authorization: `Bearer ${token}` } });
  const legacy = await getProfile();
  assert.equal((await legacy.json() as { user: { preferences: { theme: string } } }).user.preferences.theme, 'dark');
  for (const theme of THEMES) {
    const response = await fetch(`${base}/preferences`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ theme }),
    });
    assert.equal(response.status, 200);
    const persisted = await getProfile();
    assert.equal((await persisted.json() as { user: { preferences: { theme: string } } }).user.preferences.theme, theme);
  }
  const invalid = await fetch(`${base}/preferences`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ theme: 'invalid' }),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await User.findById(userId))?.preferences.theme, 'rose');
});
