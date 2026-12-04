import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPasswordResetMailer } from '../src/password-reset.mailer.js';

test('password reset mailer sends a one-time link using configured SMTP', async () => {
  let transportOptions:
    | {
        host: string;
        port: number;
        secure: boolean;
        auth: { user: string; pass: string };
      }
    | undefined;
  const sentMessages: Array<{
    from: string;
    to: string;
    subject: string;
    text: string;
  }> = [];
  const mailer = createPasswordResetMailer(
    {
      host: 'smtp.example.test',
      port: 465,
      secure: true,
      user: 'sender@example.test',
      password: 'test-password',
      from: 'sender@example.test',
    },
    (options) => {
      transportOptions = options;
      return {
        async sendMail(message) {
          sentMessages.push(message);
        },
      };
    },
  );

  await mailer.sendResetLink(
    'river@example.test',
    'https://velvetfocus.example.test/auth/reset-password?token=one-time-token',
  );

  assert.deepEqual(transportOptions, {
    host: 'smtp.example.test',
    port: 465,
    secure: true,
    auth: { user: 'sender@example.test', pass: 'test-password' },
  });
  assert.deepEqual(sentMessages, [
    {
      from: 'sender@example.test',
      to: 'river@example.test',
      subject: 'Reset your VelvetFocus password',
      text: [
        'We received a request to reset the password for your VelvetFocus account.',
        '',
        'Use this one-time link within one hour:',
        'https://velvetfocus.example.test/auth/reset-password?token=one-time-token',
        '',
        'If you did not request this, you can ignore this email.',
      ].join('\n'),
    },
  ]);
});
