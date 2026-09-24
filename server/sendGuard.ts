import type { Chat, Instance } from '@prisma/client';
import { prisma } from './db.js';

/**
 * Responsible-messaging guard. Every outbound WhatsApp message MultiBite sends goes through here:
 *
 *  1. Reply-only: we only message a customer who wrote to us within the last 24 h
 *     (MultiBite never starts conversations or sends promotions).
 *  2. Daily cap per number (Instance.dailySendLimit), so a bug or loop can't flood customers.
 *  3. One message at a time per number, with a fixed short gap between sends.
 */

export const SAFETY = {
  replyWindowHours: 24,
  minGapMs: 1000,
} as const;

export type SendBlockCode = 'OUTSIDE_REPLY_WINDOW' | 'DAILY_LIMIT' | 'ACCOUNT_OFFLINE';

export class SendBlockedError extends Error {
  constructor(
    public code: SendBlockCode,
    message: string,
  ) {
    super(message);
  }
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Throws SendBlockedError if sending to this chat now would break a rule. Demo accounts are exempt. */
export async function assertSendAllowed(instance: Instance, chat: Chat): Promise<void> {
  if (instance.isDemo) return;

  if (instance.status !== 'open') {
    throw new SendBlockedError('ACCOUNT_OFFLINE', `${instance.displayName} is not connected to WhatsApp right now.`);
  }

  const since = new Date(Date.now() - SAFETY.replyWindowHours * 3600_000);
  const recentInbound = await prisma.message.findFirst({
    where: { chatId: chat.id, direction: 'INBOUND', sender: 'CUSTOMER', createdAt: { gte: since } },
    select: { id: true },
  });
  if (!recentInbound) {
    throw new SendBlockedError(
      'OUTSIDE_REPLY_WINDOW',
      `This customer hasn't messaged in the last ${SAFETY.replyWindowHours} h. MultiBite only replies to people who wrote first.`,
    );
  }

  const sentToday = await prisma.message.count({
    where: {
      chat: { instanceId: instance.id },
      direction: 'OUTBOUND',
      sender: { in: ['AI', 'AGENT'] },
      agentName: { not: 'Phone' },
      status: 'SENT',
      createdAt: { gte: startOfToday() },
    },
  });
  if (sentToday >= instance.dailySendLimit) {
    throw new SendBlockedError(
      'DAILY_LIMIT',
      `${instance.displayName} reached its daily limit of ${instance.dailySendLimit} messages. Sending resumes tomorrow (an admin can change the limit in Settings).`,
    );
  }
}

// ─── Per-number send lane ────────────────────────────────────────────────

const lanes = new Map<string, Promise<unknown>>();
const lastSentAt = new Map<string, number>();

/** Runs `send` after any earlier send on this number has finished and the minimum gap has passed. */
export function inSendLane<T>(instanceId: string, send: () => Promise<T>): Promise<T> {
  const prev = lanes.get(instanceId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      const wait = (lastSentAt.get(instanceId) ?? 0) + SAFETY.minGapMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return await send();
      } finally {
        lastSentAt.set(instanceId, Date.now());
      }
    });
  lanes.set(instanceId, next);
  next
    .finally(() => {
      if (lanes.get(instanceId) === next) lanes.delete(instanceId);
    })
    .catch(() => undefined);
  return next;
}
