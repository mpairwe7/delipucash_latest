// Query strategies without caching
// Removed cache strategies for direct database queries

const DEFAULT_LIMIT = 100;

function clampPositiveInt(value, fallback, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(1, Math.trunc(num)), max);
}

function clampNonNegativeInt(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.trunc(num));
}

export function buildOptimizedQuery(modelName, options = {}) {
  const {
    where,
    orderBy,
    select,
    include,
    skip,
    take,
  } = options;

  const safeTake = take === undefined ? DEFAULT_LIMIT : clampPositiveInt(take, DEFAULT_LIMIT, DEFAULT_LIMIT);
  const safeSkip = skip === undefined ? 0 : clampNonNegativeInt(skip, 0);
  const query = {
    orderBy: orderBy ?? [{ createdAt: 'desc' }],
    skip: safeSkip,
    take: safeTake,
  };

  if (where !== undefined) {
    query.where = where;
  }

  if (select !== undefined) {
    query.select = select;
  }

  if (include !== undefined) {
    query.include = include;
  }

  return query;
}

export function paginate(page = 1, pageSize = DEFAULT_LIMIT) {
  const safePageSize = clampPositiveInt(pageSize, DEFAULT_LIMIT, DEFAULT_LIMIT);
  const safePage = clampPositiveInt(page, 1, Number.MAX_SAFE_INTEGER);

  return {
    skip: (safePage - 1) * safePageSize,
    take: safePageSize,
  };
}

export default {
  buildOptimizedQuery,
  paginate,
};
