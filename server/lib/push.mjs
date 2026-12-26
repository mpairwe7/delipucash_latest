import { Expo } from 'expo-server-sdk';
import prisma from './prisma.mjs';
import { createLogger } from './logger.ts';

const log = createLogger('push');

const expo = new Expo({
  accessToken: process.env.EXPO_ACCESS_TOKEN || undefined,
  useFcmV1: true,
});

function buildMessage(token, payload = {}) {
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  return {
    to: token,
    sound: safePayload.sound ?? 'default',
    title: safePayload.title ?? 'DelipuCash',
    body: safePayload.body ?? '',
    data: {
      ...(safePayload.data ?? {}),
      ...(safePayload.actionUrl ? { actionUrl: safePayload.actionUrl } : {}),
      ...(safePayload.type ? { type: safePayload.type } : {}),
    },
    priority: safePayload.priority === 'URGENT' || safePayload.priority === 'HIGH' ? 'high' : 'default',
    channelId: safePayload.channelId ?? 'default',
    badge: safePayload.badge,
    categoryId: safePayload.categoryId,
  };
}

async function tokensForUsers(userIds) {
  if (!Array.isArray(userIds) || userIds.length === 0) return [];
  const uniqueIds = [...new Set(userIds)];
  const users = await prisma.appUser.findMany({
    where: { id: { in: uniqueIds }, deletedAt: null, expoPushToken: { not: null } },
    select: { id: true, expoPushToken: true },
    take: 5000,
  });
  return users
    .filter((u) => Expo.isExpoPushToken(u.expoPushToken))
    .map((u) => ({ userId: u.id, token: u.expoPushToken }));
}

async function handleTickets(tickets, recipients) {
  const stalePairs = [];
  tickets.forEach((ticket, i) => {
    const recipient = recipients[i];
    if (!recipient) return;
    if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
      stalePairs.push(recipient);
    }
  });
  if (stalePairs.length > 0) {
    await prisma.appUser.updateMany({
      where: {
        OR: stalePairs.map((p) => ({ id: p.userId, expoPushToken: p.token })),
      },
      data: { expoPushToken: null, pushTokenUpdatedAt: new Date() },
    });
    log.info({ cleared: stalePairs.length }, 'Cleared stale Expo push tokens');
  }
}

export async function sendPush(userId, payload) {
  const recipients = await tokensForUsers([userId]);
  if (recipients.length === 0) return 0;
  return sendToTokens(recipients, payload);
}

export async function sendPushToUsers(userIds, payload) {
  const recipients = await tokensForUsers(userIds);
  if (recipients.length === 0) return 0;
  return sendToTokens(recipients, payload);
}

async function sendToTokens(recipients, payload) {
  const messages = recipients.map((r) => buildMessage(r.token, payload));
  const chunks = expo.chunkPushNotifications(messages);

  let offset = 0;
  let sentCount = 0;
  for (const chunk of chunks) {
    const chunkRecipients = recipients.slice(offset, offset + chunk.length);
    offset += chunk.length;
    try {
      const tickets = await expo.sendPushNotificationsAsync(chunk);
      await handleTickets(tickets, chunkRecipients);
      sentCount += chunk.length;
    } catch (err) {
      log.warn({ err: err.message, chunkSize: chunk.length }, 'Expo push chunk failed');
    }
  }
  return sentCount;
}

export const pushService = {
  send: sendPush,
  sendToMany: sendPushToUsers,
};

export default pushService;
