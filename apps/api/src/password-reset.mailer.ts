import nodemailer from 'nodemailer';
import type { SmtpConfig } from './config.js';
import type { PasswordResetMailer } from './password-reset.service.js';

export interface PasswordResetMail {
  from: string;
  to: string;
  subject: string;
  text: string;
}

export interface PasswordResetTransport {
  sendMail(message: PasswordResetMail): Promise<unknown>;
}

export interface PasswordResetTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  auth: {
    user: string;
    pass: string;
  };
}

type PasswordResetTransportFactory = (
  options: PasswordResetTransportOptions,
) => PasswordResetTransport;

export function createPasswordResetMailer(
  config: SmtpConfig,
  transportFactory: PasswordResetTransportFactory = createNodemailerTransport,
): PasswordResetMailer {
  const transporter = transportFactory({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.password,
    },
  });

  return {
    async sendResetLink(email, link) {
      await transporter.sendMail({
        from: config.from,
        to: email,
        subject: 'Reset your VelvetFocus password',
        text: [
          'We received a request to reset the password for your VelvetFocus account.',
          '',
          'Use this one-time link within one hour:',
          link,
          '',
          'If you did not request this, you can ignore this email.',
        ].join('\n'),
      });
    },
  };
}

function createNodemailerTransport(
  options: PasswordResetTransportOptions,
): PasswordResetTransport {
  const transporter = nodemailer.createTransport(options);
  return {
    async sendMail(message) {
      await transporter.sendMail(message);
    },
  };
}
