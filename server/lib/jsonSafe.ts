export function serializeJsonSafe(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;

  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => serializeJsonSafe(item, seen));
    }

    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = serializeJsonSafe(entry, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function safeJsonStringify(value: unknown, space?: number): string {
  const normalized = serializeJsonSafe(value);
  const serialized = JSON.stringify(normalized, null, space);
  return serialized ?? 'null';
}

export function safeJsonForHtmlScript(value: unknown, space?: number): string {
  return safeJsonStringify(value, space)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function sortKeysRecursive(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;

  if (seen.has(value)) {
    throw new TypeError('Cannot canonically stringify circular structure');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => sortKeysRecursive(item, seen));

    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortKeysRecursive(record[key], seen);
    }
    return sorted;
  } finally {
    seen.delete(value);
  }
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(sortKeysRecursive(value));
}
