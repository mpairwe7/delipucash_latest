import { z } from 'zod';
import {
  emailSchema,
  passwordSchema,
  ugandaPhoneSchema,
  uuidSchema,
  httpUrlSchema,
  registerAppleSchema,
  jobPayloadSchema,
  supportFaqRateSchema,
  supportFeedbackCreateSchema,
  supportTicketCreateSchema,
} from './validation.ts';

function toSchema(
  schema: z.ZodType,
  io: 'input' | 'output' = 'output',
): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = json;
  return rest;
}

const errorResponseSchema = z.object({
  success: z.literal(false),
  code: z.string().optional(),
  error: z.string().optional(),
  message: z.string(),
});

const signInRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

const signUpRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: ugandaPhoneSchema.optional(),
  referralCode: z.string().min(4).max(16).optional(),
});

const twoFactorVerifySchema = z.object({
  preAuthToken: z.string().min(1),
  code: z.string().regex(/^\d{6}$/),
});

const withdrawalRequestSchema = z.object({
  pointsToRedeem: z.number().int().positive().optional(),
  points: z.number().int().positive().optional(),
  cashValue: z.number().positive().optional(),
  provider: z.enum(['MTN', 'AIRTEL']),
  phoneNumber: ugandaPhoneSchema,
  type: z.enum(['CASH', 'AIRTIME']).optional(),
  redemptionType: z.enum(['CASH', 'AIRTIME']).optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
}).refine(
  (v) => v.pointsToRedeem !== undefined || v.points !== undefined || v.cashValue !== undefined,
  'Provide pointsToRedeem, points, or cashValue',
).refine(
  (v) => v.type !== undefined || v.redemptionType !== undefined,
  'Provide type or redemptionType',
);

const paymentInitiateSchema = z.object({
  phoneNumber: ugandaPhoneSchema,
  provider: z.enum(['MTN', 'AIRTEL']),
  subscriptionType: z.enum(['WEEKLY', 'MONTHLY']),
});

const ledgerEntrySchema = z.object({
  id: uuidSchema,
  direction: z.enum(['DEBIT', 'CREDIT']),
  amount: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  entryType: z.enum([
    'CREDIT_SURVEY',
    'CREDIT_QUESTION',
    'CREDIT_DAILY_REWARD',
    'CREDIT_REWARD_QUESTION',
    'CREDIT_REFERRAL',
    'CREDIT_ADMIN',
    'HOLD_WITHDRAWAL',
    'SETTLE_WITHDRAWAL',
    'RELEASE_WITHDRAWAL',
    'INSTANT_PAYOUT_RECORD',
    'ADJUSTMENT',
  ]),
  referenceType: z.string(),
  referenceId: z.string(),
  description: z.string().nullable(),
  transactionId: uuidSchema,
});

const ledgerReconcileSchema = z.object({
  success: z.literal(true),
  balanced: z.boolean(),
  globalBalanced: z.boolean(),
  totalDebits: z.number().int().nonnegative(),
  totalCredits: z.number().int().nonnegative(),
  totalAccounts: z.number().int().nonnegative(),
  accountsChecked: z.number().int().nonnegative(),
  truncated: z.boolean(),
  discrepancies: z.array(
    z.object({
      userId: uuidSchema,
      accountCode: z.string(),
      ledgerBalance: z.number().int(),
      cachedPoints: z.number().int(),
      delta: z.number().int(),
      negativeBalance: z.boolean().optional(),
    }),
  ),
});

const rewardQuestionCreateSchema = z.object({
  text: z.string().min(1).max(2000),
  options: z.record(z.string(), z.string()),
  correctAnswer: z.string().min(1),
  rewardAmount: z.number().int().positive().max(1_000_000),
  isInstantReward: z.boolean().optional(),
  maxWinners: z.number().int().min(1).max(10).optional(),
});

const surveySubmitSchema = z.object({
  responses: z.record(z.string(), z.unknown()),
});

const videoCreateSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  duration: z.number().int().min(0).max(86400).optional(),
});

const adCreateSchema = z.object({
  title: z.string().min(1).max(200),
  targetUrl: httpUrlSchema.optional(),
  pricingModel: z.enum(['cpm', 'cpc', 'cpa', 'flat']),
  totalBudget: z.number().positive(),
  bidAmount: z.number().positive(),
});

const r2PresignUploadSchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  type: z.enum(['video', 'thumbnail']).optional(),
  fileSize: z.number().int().positive().optional(),
});

const jsonRef = (name: string) => ({
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${name}` } } },
});

const errResponses = {
  '400': { description: 'Validation error', ...jsonRef('ErrorResponse') },
  '401': { description: 'Authentication required', ...jsonRef('ErrorResponse') },
  '403': { description: 'Forbidden / integrity verification failed', ...jsonRef('ErrorResponse') },
};

export function buildOpenApiDocument() {
  const schemas: Record<string, Record<string, unknown>> = {
    ErrorResponse: toSchema(errorResponseSchema),
    SignInRequest: toSchema(signInRequestSchema),
    SignUpRequest: toSchema(signUpRequestSchema),
    TwoFactorVerifyRequest: toSchema(twoFactorVerifySchema),
    WithdrawalRequest: toSchema(withdrawalRequestSchema),
    PaymentInitiateRequest: toSchema(paymentInitiateSchema),
    LedgerEntry: toSchema(ledgerEntrySchema),
    LedgerReconcileReport: toSchema(ledgerReconcileSchema),
    AppleAttestRegisterRequest: toSchema(registerAppleSchema),
    InternalPayoutJobRequest: toSchema(jobPayloadSchema),
    RewardQuestionCreateRequest: toSchema(rewardQuestionCreateSchema),
    SurveySubmitRequest: toSchema(surveySubmitSchema),
    VideoCreateRequest: toSchema(videoCreateSchema),
    AdCreateRequest: toSchema(adCreateSchema),
    R2PresignUploadRequest: toSchema(r2PresignUploadSchema),
    SupportFaqRateRequest: toSchema(supportFaqRateSchema, 'input'),
    SupportTicketCreateRequest: toSchema(supportTicketCreateSchema, 'input'),
    SupportFeedbackCreateRequest: toSchema(supportFeedbackCreateSchema, 'input'),
  };

  return {
    openapi: '3.1.0',
    info: {
      title: 'DelipuCash Backend API',
      version: '1.0.0',
      description: 'High-stakes rewards, surveys, videos, ads, double-entry ledger, and Mobile Money payout API.',
    },
    servers: [
      { url: 'https://delipucash-latest.vercel.app', description: 'Production (Vercel)' },
      { url: 'http://localhost:3000', description: 'Local development' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'HS256 access token carrying active session sid.',
        },
        playIntegrity: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Play-Integrity-Token',
          description: 'Android Play Integrity token paired with single-use X-Play-Integrity-Nonce.',
        },
        appleAppAttest: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Apple-Attest-Assertion',
          description: 'iOS Secure Enclave CBOR assertion paired with X-Apple-Attest-Key-Id, X-Apple-Attest-Client-Data, and X-Apple-Attest-Challenge.',
        },
        callbackHmac: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Callback-Signature',
          description: 'HMAC-SHA256 hex digest over `${timestamp}.${rawBody}` paired with X-Callback-Timestamp.',
        },
        qstashSignature: {
          type: 'apiKey',
          in: 'header',
          name: 'Upstash-Signature',
          description: 'Upstash QStash JWT signature verified against raw request body.',
        },
        cronBearer: {
          type: 'http',
          scheme: 'bearer',
          description: 'Vercel Cron secret matched timing-safely against CRON_SECRET.',
        },
      },
      schemas,
    },
    paths: {
      '/api/health': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          responses: { '200': { description: 'Service alive' } },
        },
      },
      '/api/health/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe including PostgreSQL latency check',
          responses: { '200': { description: 'Ready' }, '503': { description: 'Database unavailable' } },
        },
      },
      '/api/openapi.json': {
        get: {
          tags: ['Meta'],
          summary: 'OpenAPI 3.1.0 contract (admin-gated in production unless ENABLE_OPENAPI_SPEC=true)',
          responses: { '200': { description: 'OpenAPI JSON document' }, '401': errResponses['401'], '403': errResponses['403'] },
        },
      },
      '/api/auth/signup': {
        post: {
          tags: ['Auth'],
          summary: 'Register user account with optional referral code',
          requestBody: { required: true, ...jsonRef('SignUpRequest') },
          responses: { '201': { description: 'Registered with access/refresh token pair' }, '400': errResponses['400'] },
        },
      },
      '/api/auth/signin': {
        post: {
          tags: ['Auth'],
          summary: 'Sign in (returns preAuthToken when 2FA is enabled)',
          requestBody: { required: true, ...jsonRef('SignInRequest') },
          responses: { '200': { description: 'Token pair or twoFactorRequired + preAuthToken' }, '401': errResponses['401'] },
        },
      },
      '/api/auth/two-factor/verify-login': {
        post: {
          tags: ['Auth'],
          summary: 'Complete 2FA login with preAuthToken and 6-digit OTP',
          requestBody: { required: true, ...jsonRef('TwoFactorVerifyRequest') },
          responses: { '200': { description: 'Token pair issued' }, '401': errResponses['401'] },
        },
      },
      '/api/auth/delete-account': {
        post: {
          tags: ['Auth'],
          summary: 'Schedule soft deletion (returns 409 PENDING_WITHDRAWAL while withdrawals are pending)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Scheduled for deletion' }, '409': { description: 'Pending withdrawal blocks deletion' } },
        },
      },
      '/api/payments/initiate': {
        post: {
          tags: ['Payments'],
          summary: 'Initiate Mobile Money subscription collection',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('PaymentInitiateRequest') },
          responses: { '200': { description: 'Collection succeeded' }, '202': { description: 'Collection pending' }, '400': errResponses['400'] },
        },
      },
      '/api/payments/withdraw': {
        post: {
          tags: ['Payments'],
          summary: 'Redeem points for MoMo payout (Play Integrity on Android, App Attest on iOS)',
          security: [{ bearerAuth: [], playIntegrity: [] }, { bearerAuth: [], appleAppAttest: [] }],
          requestBody: { required: true, ...jsonRef('WithdrawalRequest') },
          responses: {
            '200': { description: 'Withdrawal settled' },
            '202': { description: 'Withdrawal queued via QStash or pending provider confirmation' },
            '403': errResponses['403'],
            '409': { description: 'Concurrent or duplicate withdrawal' },
          },
        },
      },
      '/api/payments/disburse': {
        post: {
          tags: ['Payments'],
          summary: 'Admin-only direct disbursement (requires UUID X-Idempotency-Key when supplied)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Disbursed' }, '400': errResponses['400'], '403': errResponses['403'] },
        },
      },
      '/api/payments/callback': {
        post: {
          tags: ['Payments'],
          summary: 'MoMo provider webhook callback verified via HMAC-SHA256 over rawBody',
          security: [{ callbackHmac: [] }],
          responses: { '200': { description: 'Handled' }, '401': errResponses['401'], '503': { description: 'Provider re-query failed' } },
        },
      },
      '/api/rewards/redeem': {
        post: {
          tags: ['Rewards'],
          summary: 'Redeem reward points (unified device attestation enforced)',
          security: [{ bearerAuth: [], playIntegrity: [] }, { bearerAuth: [], appleAppAttest: [] }],
          requestBody: { required: true, ...jsonRef('WithdrawalRequest') },
          responses: { '200': { description: 'Settled' }, '202': { description: 'Queued/Pending' }, '403': errResponses['403'] },
        },
      },
      '/api/quiz/redeem': {
        post: {
          tags: ['Quiz'],
          summary: 'Redeem quiz points (unified device attestation enforced)',
          security: [{ bearerAuth: [], playIntegrity: [] }, { bearerAuth: [], appleAppAttest: [] }],
          requestBody: { required: true, ...jsonRef('WithdrawalRequest') },
          responses: { '200': { description: 'Settled' }, '202': { description: 'Queued/Pending' }, '403': errResponses['403'] },
        },
      },
      '/api/quiz/disburse': {
        post: {
          tags: ['Quiz'],
          summary: 'Admin-only quiz disbursement',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Disbursed' }, '403': errResponses['403'] },
        },
      },
      '/api/ledger/me': {
        get: {
          tags: ['Ledger'],
          summary: 'Paginated append-only double-entry ledger entries for authenticated user',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Ledger entries list' }, '401': errResponses['401'] },
        },
      },
      '/api/ledger/reconcile': {
        get: {
          tags: ['Ledger'],
          summary: 'Admin-only global double-entry balance and cached-points reconciliation report',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Reconciliation report', ...jsonRef('LedgerReconcileReport') }, '403': errResponses['403'] },
        },
      },
      '/api/attestation/challenge': {
        get: {
          tags: ['Attestation'],
          summary: 'Issue single-use App Attest challenge and Play Integrity nonce',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Challenge and nonce issued' }, '401': errResponses['401'] },
        },
      },
      '/api/attestation/apple/register': {
        post: {
          tags: ['Attestation'],
          summary: 'Verify Apple App Attest CBOR attestation object and bind P-256 hardware key',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('AppleAttestRegisterRequest') },
          responses: { '201': { description: 'Hardware key bound' }, '403': errResponses['403'], '503': { description: 'APPLE_TEAM_ID missing' } },
        },
      },
      '/api/internal/jobs/payout': {
        post: {
          tags: ['Internal Jobs'],
          summary: 'Durable QStash payout worker endpoint',
          security: [{ qstashSignature: [] }, { cronBearer: [] }],
          requestBody: { required: true, ...jsonRef('InternalPayoutJobRequest') },
          responses: { '200': { description: 'Processed' }, '401': errResponses['401'] },
        },
      },
      '/api/internal/jobs/reconcile-one': {
        post: {
          tags: ['Internal Jobs'],
          summary: 'Durable QStash delayed reconciliation check for a single payout',
          security: [{ qstashSignature: [] }, { cronBearer: [] }],
          requestBody: { required: true, ...jsonRef('InternalPayoutJobRequest') },
          responses: { '200': { description: 'Reconciled' }, '401': errResponses['401'] },
        },
      },
      '/api/internal/jobs/reconcile-sweep': {
        get: {
          tags: ['Internal Jobs'],
          summary: 'Scheduled reconciliation sweep (Vercel Cron or QStash)',
          security: [{ qstashSignature: [] }, { cronBearer: [] }],
          responses: { '200': { description: 'Sweep summary' }, '401': errResponses['401'] },
        },
        post: {
          tags: ['Internal Jobs'],
          summary: 'Scheduled reconciliation sweep (QStash Schedule)',
          security: [{ qstashSignature: [] }, { cronBearer: [] }],
          responses: { '200': { description: 'Sweep summary' }, '401': errResponses['401'] },
        },
      },
      '/api/surveys/{surveyId}/responses': {
        post: {
          tags: ['Surveys'],
          summary: 'Submit survey response with atomic maxResponses guard and ledger credit',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('SurveySubmitRequest') },
          responses: { '201': { description: 'Submitted' }, '409': { description: 'Already submitted' }, '410': { description: 'Survey full or expired' } },
        },
      },
      '/api/reward-questions/create': {
        post: {
          tags: ['Reward Questions'],
          summary: 'Moderator/Admin create reward question',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('RewardQuestionCreateRequest') },
          responses: { '201': { description: 'Created' }, '403': errResponses['403'] },
        },
      },
      '/api/r2/presign/upload': {
        post: {
          tags: ['Storage'],
          summary: 'Generate size-constrained presigned R2 upload URL',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('R2PresignUploadRequest') },
          responses: { '200': { description: 'Presigned URL generated' }, '401': errResponses['401'] },
        },
      },
      '/api/r2/delete/{key}': {
        delete: {
          tags: ['Storage'],
          summary: 'Delete caller-owned R2 object under allowed media prefixes',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Deleted' }, '400': errResponses['400'], '403': errResponses['403'] },
        },
      },
      '/api/users/login-session': {
        post: {
          tags: ['Users'],
          summary: 'Deprecated endpoint returning 410 Gone',
          security: [{ bearerAuth: [] }],
          responses: { '410': { description: 'Endpoint disabled' } },
        },
      },
      '/api/videos': {
        post: {
          tags: ['Videos'],
          summary: 'Create video record',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('VideoCreateRequest') },
          responses: { '201': { description: 'Created' }, '401': errResponses['401'] },
        },
      },
      '/api/ads': {
        post: {
          tags: ['Ads'],
          summary: 'Create ad campaign',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonRef('AdCreateRequest') },
          responses: { '201': { description: 'Created' }, '401': errResponses['401'] },
        },
      },
      '/api/config/rewards': {
        put: {
          tags: ['Config'],
          summary: 'Admin-only update of reward bounds and exchange ratio',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Updated' }, '403': errResponses['403'] },
        },
      },
      '/api/support/faqs': {
        get: {
          tags: ['Support'],
          summary: 'List curated FAQs merged with persisted helpfulness ratings',
          responses: { '200': { description: 'FAQ items list' }, '400': errResponses['400'] },
        },
      },
      '/api/support/faqs/search': {
        get: {
          tags: ['Support'],
          summary: 'Search FAQs by query string',
          responses: { '200': { description: 'Matching FAQ items list' }, '400': errResponses['400'] },
        },
      },
      '/api/support/faqs/{id}/rate': {
        post: {
          tags: ['Support'],
          summary: 'Increment helpful/notHelpful rating counter for a curated FAQ',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string' },
              description: 'Curated FAQ identifier',
            },
          ],
          requestBody: { required: true, ...jsonRef('SupportFaqRateRequest') },
          responses: { '200': { description: 'Updated rating totals' }, '400': errResponses['400'], '401': errResponses['401'], '403': errResponses['403'], '503': { description: 'Support storage initializing' } },
        },
      },
      '/api/support/faq-categories': {
        get: {
          tags: ['Support'],
          summary: 'List FAQ categories with item counts',
          responses: { '200': { description: 'FAQ category counts' } },
        },
      },
      '/api/support/contacts': {
        get: {
          tags: ['Support'],
          summary: 'List support contact methods with Tawk availability flag',
          responses: { '200': { description: 'Contact methods list' } },
        },
      },
      '/api/support/quick-actions': {
        get: {
          tags: ['Support'],
          summary: 'List support quick actions',
          responses: { '200': { description: 'Quick actions list' } },
        },
      },
      '/api/support/tutorials': {
        get: {
          tags: ['Support'],
          summary: 'List support tutorials with optional category filter',
          responses: { '200': { description: 'Tutorials list' }, '400': errResponses['400'] },
        },
      },
      '/api/support/tickets': {
        get: {
          tags: ['Support'],
          summary: 'List caller support tickets (latest 50)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Caller tickets list' }, '401': errResponses['401'], '503': { description: 'Support storage initializing' } },
        },
        post: {
          tags: ['Support'],
          summary: 'Create support ticket (optional auth; supports actor-scoped X-Idempotency-Key)',
          requestBody: { required: true, ...jsonRef('SupportTicketCreateRequest') },
          responses: { '200': { description: 'Idempotent replay' }, '201': { description: 'Ticket created' }, '400': errResponses['400'], '401': errResponses['401'], '403': errResponses['403'], '503': { description: 'Support storage initializing' } },
        },
      },
      '/api/support/feedback': {
        post: {
          tags: ['Support'],
          summary: 'Submit app feedback (optional auth; supports actor-scoped X-Idempotency-Key)',
          requestBody: { required: true, ...jsonRef('SupportFeedbackCreateRequest') },
          responses: { '200': { description: 'Idempotent replay' }, '201': { description: 'Feedback saved' }, '400': errResponses['400'], '401': errResponses['401'], '403': errResponses['403'], '503': { description: 'Support storage initializing' } },
        },
      },
    },
  };
}
