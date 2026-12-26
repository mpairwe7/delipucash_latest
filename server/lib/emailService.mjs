import 'dotenv/config';
import nodemailer from 'nodemailer';
import { escapeHtml } from './jsonSafe.ts';
import { createLogger } from './logger.ts';
import { isProduction } from './env.ts';

const log = createLogger('email');

function parsePort(raw) {
  const port = Number.parseInt(raw || '587', 10);
  return Number.isFinite(port) && port > 0 && port <= 65535 ? port : 587;
}

const createTransporter = () => {
  const isConfigured = process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS;
  if (!isConfigured) {
    if (!isProduction() && process.env.NODE_ENV !== 'test') {
      log.warn('Email service not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS)');
    }
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parsePort(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
};

let transporter = createTransporter();

export const reinitializeTransporter = () => {
  transporter = createTransporter();
};

const APP_NAME = 'DelipuCash';
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@delipucash.com';

const generate2FAEmailTemplate = (code, userName, expiryMinutes = 10, magicLinkUrl = null) => {
  const safeName = escapeHtml(userName || 'there');
  const safeCode = escapeHtml(code);
  const safeSupport = escapeHtml(SUPPORT_EMAIL);
  const safeExpiry = escapeHtml(expiryMinutes);
  const safeMagicLink = magicLinkUrl ? escapeHtml(magicLinkUrl) : null;

  const magicLinkSection = safeMagicLink
    ? `
              <div style="text-align: center; margin-bottom: 24px;">
                <a href="${safeMagicLink}" style="display: inline-block; background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 700; font-size: 16px;">
                  Verify My Login
                </a>
              </div>
              <div style="text-align: center; margin-bottom: 20px; position: relative;">
                <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 0;">
                <span style="position: relative; top: -10px; background-color: #ffffff; padding: 0 12px; color: #9ca3af; font-size: 13px;">
                  Or enter this code manually
                </span>
              </div>
  `
    : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your ${APP_NAME} Verification Code</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
        <tr><td style="background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); padding: 32px; text-align: center;">
          <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Verification Code</h1>
        </td></tr>
        <tr><td style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 16px;">Hi ${safeName},</p>
          <p style="margin: 0 0 24px; color: #6b7280; font-size: 14px; line-height: 1.5;">
            You requested a verification code for your ${APP_NAME} account.${safeMagicLink ? ' Tap the button below or enter the code manually:' : ' Use the code below to complete your sign-in:'}
          </p>
          ${magicLinkSection}
          <div style="background-color: #f3f4f6; border-radius: 8px; padding: 24px; text-align: center; margin-bottom: 24px;">
            <span style="font-family: 'Courier New', monospace; font-size: 36px; font-weight: 700; letter-spacing: 8px; color: #6366f1;">${safeCode}</span>
          </div>
          <p style="margin: 0 0 8px; color: #6b7280; font-size: 13px;">This code expires in <strong>${safeExpiry} minutes</strong>.</p>
          <p style="margin: 0 0 24px; color: #9ca3af; font-size: 13px;">If you didn't request this code, please ignore this email or contact support.</p>
          <div style="background-color: #fef3c7; border-left: 4px solid #f59e0b; padding: 12px 16px; border-radius: 0 4px 4px 0;">
            <p style="margin: 0; color: #92400e; font-size: 13px;"><strong>Security Tip:</strong> Never share this code with anyone.</p>
          </div>
        </td></tr>
        <tr><td style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0 0 8px; color: #9ca3af; font-size: 12px;">&copy; ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.</p>
          <p style="margin: 0; color: #9ca3af; font-size: 12px;">Questions? Contact <a href="mailto:${safeSupport}" style="color: #6366f1;">${safeSupport}</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
};

const generatePasswordResetTemplate = (resetLink, userName, expiryMinutes = 30) => {
  const safeName = escapeHtml(userName || 'there');
  const safeLink = escapeHtml(resetLink);
  const safeSupport = escapeHtml(SUPPORT_EMAIL);
  const safeExpiry = escapeHtml(expiryMinutes);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your ${APP_NAME} Password</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
        <tr><td style="background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); padding: 32px; text-align: center;">
          <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Password Reset</h1>
        </td></tr>
        <tr><td style="padding: 32px;">
          <p style="margin: 0 0 16px; color: #374151; font-size: 16px;">Hi ${safeName},</p>
          <p style="margin: 0 0 24px; color: #6b7280; font-size: 14px; line-height: 1.5;">
            We received a request to reset the password for your ${APP_NAME} account. Tap the button below to reset your password:
          </p>
          <div style="text-align: center; margin-bottom: 24px;">
            <a href="${safeLink}" style="display: inline-block; background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">
              Reset Password
            </a>
          </div>
          <p style="margin: 0 0 8px; color: #6b7280; font-size: 13px;">This link expires in <strong>${safeExpiry} minutes</strong>.</p>
          <p style="margin: 0 0 24px; color: #9ca3af; font-size: 13px;">If you didn't request a password reset, please ignore this email.</p>
          <div style="background-color: #f3f4f6; border-radius: 8px; padding: 16px;">
            <p style="margin: 0 0 8px; color: #6b7280; font-size: 12px;">If the button doesn't work, copy and paste this link:</p>
            <p style="margin: 0; color: #6366f1; font-size: 12px; word-break: break-all;">${safeLink}</p>
          </div>
        </td></tr>
        <tr><td style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
          <p style="margin: 0 0 8px; color: #9ca3af; font-size: 12px;">&copy; ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.</p>
          <p style="margin: 0; color: #9ca3af; font-size: 12px;">Questions? Contact <a href="mailto:${safeSupport}" style="color: #6366f1;">${safeSupport}</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
};

export const send2FACode = async (to, code, userName = '', expiryMinutes = 10, magicLinkUrl = null) => {
  if (!transporter) {
    if (!isProduction()) {
      log.warn('Email transporter not configured — returning devCode in non-production');
      return { success: false, error: 'Email service not configured', devCode: code };
    }
    log.error('Email transporter not configured in production — cannot send 2FA code');
    return { success: false, error: 'Email service not configured' };
  }

  try {
    const info = await transporter.sendMail({
      from: `"${APP_NAME}" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
      to,
      subject: `${code} is your ${APP_NAME} verification code`,
      text: `Your ${APP_NAME} verification code is: ${code}\n\nThis code expires in ${expiryMinutes} minutes.\n\nIf you didn't request this code, please ignore this email.`,
      html: generate2FAEmailTemplate(code, userName, expiryMinutes, magicLinkUrl),
    });

    log.info({ messageId: info.messageId }, '2FA email sent');
    return { success: true, messageId: info.messageId };
  } catch (error) {
    log.error({ err: error.message }, 'Failed to send 2FA email');
    return { success: false, error: error.message };
  }
};

export const sendPasswordResetEmail = async (to, resetLink, userName = '') => {
  if (!transporter) {
    log.warn('Email transporter not configured — cannot send password reset email');
    return { success: false, error: 'Email service not configured' };
  }

  try {
    const info = await transporter.sendMail({
      from: `"${APP_NAME}" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
      to,
      subject: `Reset your ${APP_NAME} password`,
      text: `You requested to reset your ${APP_NAME} password.\n\nClick this link to reset: ${resetLink}\n\nThis link expires in 30 minutes.\n\nIf you didn't request this, please ignore this email.`,
      html: generatePasswordResetTemplate(resetLink, userName, 30),
    });

    log.info({ messageId: info.messageId }, 'Password reset email sent');
    return { success: true, messageId: info.messageId };
  } catch (error) {
    log.error({ err: error.message }, 'Failed to send password reset email');
    return { success: false, error: error.message };
  }
};

export const sendEmail = async (to, subject, text, html = null) => {
  if (!transporter) {
    log.warn('Email transporter not configured — cannot send email');
    return { success: false, error: 'Email service not configured' };
  }

  try {
    const info = await transporter.sendMail({
      from: `"${APP_NAME}" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      ...(html && { html }),
    });

    log.info({ messageId: info.messageId }, 'Email sent');
    return { success: true, messageId: info.messageId };
  } catch (error) {
    log.error({ err: error.message }, 'Failed to send email');
    return { success: false, error: error.message };
  }
};

export const isEmailConfigured = () => transporter !== null;

export default {
  send2FACode,
  sendPasswordResetEmail,
  sendEmail,
  isEmailConfigured,
  reinitializeTransporter,
};
