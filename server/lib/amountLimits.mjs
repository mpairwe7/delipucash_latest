import { isSandbox } from './mtnConfig.mjs';

const PRODUCTION_LIMITS = {
  MTN: {
    collection: { min: 500, max: 5_000_000 },
    disbursement: { min: 500, max: 5_000_000 },
  },
  AIRTEL: {
    collection: { min: 500, max: 5_000_000 },
    disbursement: { min: 500, max: 5_000_000 },
  },
};

const SANDBOX_LIMITS = {
  MTN: {
    collection: { min: 1, max: 100_000_000 },
    disbursement: { min: 1, max: 100_000_000 },
  },
  AIRTEL: {
    collection: { min: 1, max: 100_000_000 },
    disbursement: { min: 1, max: 100_000_000 },
  },
};

export const getLimits = (provider, operation) => {
  const table = isSandbox ? SANDBOX_LIMITS : PRODUCTION_LIMITS;
  if (typeof provider !== 'string' || !Object.hasOwn(table, provider)) {
    throw new Error(`Unknown provider: ${String(provider)}. Expected MTN or AIRTEL.`);
  }
  const providerLimits = table[provider];
  if (typeof operation !== 'string' || !Object.hasOwn(providerLimits, operation)) {
    throw new Error(`Unknown operation: ${String(operation)}. Expected collection or disbursement.`);
  }
  return providerLimits[operation];
};

const validateAmount = (amount, provider, operation) => {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount)) {
    throw new Error('Invalid amount: must be a finite integer');
  }

  if (amount <= 0) {
    throw new Error('Invalid amount: must be greater than 0');
  }

  const { min, max } = getLimits(provider, operation);

  if (amount < min) {
    throw new Error(
      `Amount UGX ${amount.toLocaleString()} is below the minimum of UGX ${min.toLocaleString()} for ${provider} ${operation}`,
    );
  }

  if (amount > max) {
    throw new Error(
      `Amount UGX ${amount.toLocaleString()} exceeds the maximum of UGX ${max.toLocaleString()} for ${provider} ${operation}`,
    );
  }
};

export const validateCollectionAmount = (amount, provider) => {
  validateAmount(amount, provider, 'collection');
};

export const validateDisbursementAmount = (amount, provider) => {
  validateAmount(amount, provider, 'disbursement');
};
