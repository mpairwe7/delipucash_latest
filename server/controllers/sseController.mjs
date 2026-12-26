import prisma from '../lib/prisma.mjs';
import { cleanupOldEvents } from '../lib/eventBus.mjs';
import { subscribe, isListenerActive } from '../lib/pgNotify.mjs';
import { safeJsonStringify } from '../lib/jsonSafe.ts';

const CONNECTION_TTL_MS = parseInt(process.env.SSE_CONNECTION_TTL_MS || '25000', 10) || 25_000;
const HEARTBEAT_INTERVAL_MS = parseInt(process.env.SSE_HEARTBEAT_MS || '15000', 10) || 15_000;
const SAFETY_POLL_MS = parseInt(process.env.SSE_SAFETY_POLL_MS || '30000', 10) || 30_000;
const LEGACY_POLL_MS = parseInt(process.env.SSE_POLL_MS || '3000', 10) || 3_000;
const MAX_EVENTS_PER_FLUSH = 50;
const MAX_CONNECTIONS_PER_USER = 5;
const MAX_TOPIC_FILTERS = 20;

const connectionCounts = new Map();

function incrementConnections(userId) {
  const count = (connectionCounts.get(userId) || 0) + 1;
  connectionCounts.set(userId, count);
  return count;
}

function decrementConnections(userId) {
  const count = (connectionCounts.get(userId) || 1) - 1;
  if (count <= 0) connectionCounts.delete(userId);
  else connectionCounts.set(userId, count);
}

function parseTopicFilter(rawTopics) {
  if (!rawTopics || typeof rawTopics !== 'string') return null;
  const valid = rawTopics
    .split(',')
    .map((t) => t.trim())
    .filter((t) => /^[\w.]{1,50}$/.test(t))
    .slice(0, MAX_TOPIC_FILTERS);
  return valid.length > 0 ? new Set(valid) : null;
}

export const sseStream = async (req, res) => {
  const userId = req.user?.id || req.userRef;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

  if ((connectionCounts.get(userId) || 0) >= MAX_CONNECTIONS_PER_USER) {
    return res.status(429).json({
      success: false,
      message: `Too many SSE connections (max ${MAX_CONNECTIONS_PER_USER})`,
    });
  }
  incrementConnections(userId);

  const topicFilter = parseTopicFilter(req.query.topics);
  const lastEventIdHeader = req.headers['last-event-id'];
  const parsedSeq = parseInt(String(lastEventIdHeader || '0'), 10);
  let lastSeq = Number.isFinite(parsedSeq) && parsedSeq > 0 ? parsedSeq : 0;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff',
  });
  res.flushHeaders?.();
  res.write('retry: 3000\n\n');
  res.write(`: connected (mode: ${isListenerActive() ? 'push' : 'poll'})\n\n`);

  let isOpen = true;
  let flushing = false;
  let pendingFlush = false;
  let heartbeatTimer = null;
  let pollTimer = null;
  let ttlTimer = null;
  let unsubscribe = null;

  const cleanup = () => {
    if (!isOpen) return;
    isOpen = false;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (pollTimer) clearInterval(pollTimer);
    if (ttlTimer) clearTimeout(ttlTimer);
    if (unsubscribe) unsubscribe();
    decrementConnections(userId);
    try {
      res.end();
    } catch {
      // Socket already closed
    }
    cleanupOldEvents(60).catch(() => {});
  };

  req.on('close', cleanup);
  req.on('error', cleanup);

  const runFlush = async () => {
    if (!isOpen) return;
    if (flushing) {
      pendingFlush = true;
      return;
    }
    flushing = true;
    try {
      do {
        pendingFlush = false;
        lastSeq = await flushEvents(res, userId, lastSeq, topicFilter);
      } while (pendingFlush && isOpen);
    } catch (err) {
      console.error('[SSE] Flush error:', err.message);
    } finally {
      flushing = false;
    }
  };

  await runFlush();
  if (!isOpen) return;

  ttlTimer = setTimeout(() => {
    if (!isOpen) return;
    try {
      res.write('event: reconnect\ndata: {"reason":"ttl"}\n\n');
    } catch {
      // Ignore write error on close
    }
    cleanup();
  }, CONNECTION_TTL_MS);

  heartbeatTimer = setInterval(() => {
    if (!isOpen) return;
    try {
      res.write(`:heartbeat ${Date.now()}\n\n`);
    } catch {
      cleanup();
    }
  }, HEARTBEAT_INTERVAL_MS);

  if (isListenerActive()) {
    unsubscribe = subscribe(userId, () => {
      void runFlush();
    });
  }

  const pollInterval = isListenerActive() ? SAFETY_POLL_MS : LEGACY_POLL_MS;
  pollTimer = setInterval(() => {
    void runFlush();
  }, pollInterval);
};

export const ssePoll = async (req, res) => {
  const userId = req.user?.id || req.userRef;
  if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

  const parsedSeq = parseInt(String(req.query.lastSeq || '0'), 10);
  const lastSeq = Number.isFinite(parsedSeq) && parsedSeq > 0 ? parsedSeq : 0;
  const topicFilter = parseTopicFilter(req.query.topics);

  const events = await prisma.sSEEvent.findMany({
    where: {
      userId,
      seq: { gt: lastSeq },
      ...(topicFilter ? { type: { in: [...topicFilter] } } : {}),
    },
    orderBy: { seq: 'asc' },
    take: MAX_EVENTS_PER_FLUSH,
    select: { seq: true, type: true, payload: true },
  });

  return res.json({ events });
};

export const sseHealth = (_req, res) => {
  res.json({
    mode: isListenerActive() ? 'push' : 'poll',
    heartbeatMs: HEARTBEAT_INTERVAL_MS,
    ttlMs: CONNECTION_TTL_MS,
    pollMs: isListenerActive() ? SAFETY_POLL_MS : LEGACY_POLL_MS,
  });
};

async function flushEvents(res, userId, lastSeq, topicFilter) {
  const events = await prisma.sSEEvent.findMany({
    where: {
      userId,
      seq: { gt: lastSeq },
      ...(topicFilter ? { type: { in: [...topicFilter] } } : {}),
    },
    orderBy: { seq: 'asc' },
    take: MAX_EVENTS_PER_FLUSH,
  });

  for (const event of events) {
    const safeType = String(event.type || '').replace(/[\r\n]/g, '');
    const sseMessage = `id: ${event.seq}\nevent: ${safeType}\ndata: ${safeJsonStringify(event.payload)}\n\n`;
    const canContinue = res.write(sseMessage);
    lastSeq = event.seq;
    if (!canContinue) break;
  }
  return lastSeq;
}
