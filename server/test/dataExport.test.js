/**
 * Unit tests for GDPR data export (lib/dataExport.mjs).
 * Verifies BigInt JSON serialization, private cache/attachment headers, and email delivery.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const uploadCalls = [];
const signedUrlCalls = [];
const emailCalls = [];

const emptyList = mock.fn(async () => []);
const prismaMock = {
  appUser: {
    findUnique: mock.fn(async () => ({
      id: 'u-1',
      email: 'alice@example.com',
      firstName: 'Alice',
      lastName: 'Doe',
      points: 120,
    })),
  },
  loginSession: { findMany: emptyList },
  notification: { findMany: emptyList },
  question: { findMany: emptyList },
  response: { findMany: emptyList },
  survey: { findMany: emptyList },
  surveyResponse: { findMany: emptyList },
  reward: { findMany: emptyList },
  rewardRedemption: { findMany: emptyList },
  rewardQuestionAttempt: { findMany: emptyList },
  questionAttempt: { findMany: emptyList },
  payment: { findMany: emptyList },
  video: {
    findMany: mock.fn(async () => [
      { id: 'v-1', title: 'Big clip', fileSize: 9007199254740993n, createdAt: new Date('2026-01-01T00:00:00.000Z') },
    ]),
  },
  videoLike: { findMany: emptyList },
  videoBookmark: { findMany: emptyList },
  comment: { findMany: emptyList },
  videoShare: { findMany: emptyList },
  videoFeedback: { findMany: emptyList },
  ad: { findMany: emptyList },
  referral: { findMany: emptyList, findUnique: mock.fn(async () => null) },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../lib/r2.mjs', {
  exports: {
    generateObjectKey: (folder, name, uid) => `${folder}/${uid}/${name}`,
    uploadFile: async (buffer, key, contentType, metadata, options) => {
      uploadCalls.push({ buffer, key, contentType, metadata, options });
    },
    getSignedDownloadUrl: async (key, ttl, opts) => {
      signedUrlCalls.push({ key, ttl, opts });
      return `https://r2.example.com/${key}?sig=1&a=b`;
    },
  },
});
mock.module('../lib/emailService.mjs', {
  exports: {
    sendEmail: async (to, subject, text, html) => {
      emailCalls.push({ to, subject, text, html });
      return { success: true };
    },
  },
});

const { exportUserData } = await import('../lib/dataExport.mjs');

test('exportUserData serializes BigInt safely, sets private attachment headers, and escapes email HTML', async () => {
  const result = await exportUserData('u-1', { email: 'alice@example.com' });

  assert.equal(result.key, 'exports/u-1/delipucash-export.json');
  assert.equal(result.expiresInSeconds, 48 * 60 * 60);
  assert.equal(uploadCalls.length, 1);

  const upload = uploadCalls[0];
  assert.equal(upload.contentType, 'application/json');
  assert.equal(upload.options.cacheControl, 'private, no-store');
  assert.match(upload.options.contentDisposition, /^attachment;/);

  const parsed = JSON.parse(upload.buffer.toString('utf8'));
  assert.equal(parsed.videosUploaded[0].fileSize, '9007199254740993');
  assert.equal(parsed.videosUploaded[0].createdAt, '2026-01-01T00:00:00.000Z');

  assert.equal(signedUrlCalls[0].opts.responseContentDisposition, 'attachment; filename="delipucash-export.json"');
  assert.equal(emailCalls.length, 1);
  assert.equal(emailCalls[0].to, 'alice@example.com');
  assert.ok(emailCalls[0].html.includes('&amp;'));
});
