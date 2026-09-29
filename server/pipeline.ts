import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Chat, Instance, Message } from '@prisma/client';
import { prisma } from './db.js';
import { config } from './config.js';
import { emit } from './realtime.js';
import { createLogger } from './logger.js';
import { evolution } from './services/evolution.js';
import { transcribeAudio } from './services/stt.js';
import { askAiBot } from './services/aiBot.js';
import { assertSendAllowed, inSendLane, SendBlockedError } from './sendGuard.js';
import { jidToPhone, normalizePhone, previewFor, toChatDTO, toInstanceDTO, toMessageDTO, toOrderDTO } from './serialize.js';
import type { InboundCall, InboundMessage, ParsedEvent } from './webhook/parser.js';
import type { AiChatRequest, AiOrderPayload, ContactType, HumanAlert, MessageSender, OrderStatus } from '../shared/types.js';
import { ORDER_STATUSES } from '../shared/types.js';

const log = createLogger('pipeline');

// ─── Per-chat serial queue ───────────────────────────────────────────────
// Messages from the same customer are processed strictly in order so the AI
// never receives two concurrent turns for one conversation.
const queues = new Map<string, Promise<unknown>>();
function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  queues.set(key, next);
  next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  }).catch(() => undefined);
  return next;
}

// ─── Emit helpers ────────────────────────────────────────────────────────

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Outbound WhatsApp messages (bot + staff) actually sent from this number today. */
export function countSentToday(instanceId: string) {
  return prisma.message.count({
    where: {
      chat: { instanceId },
      direction: 'OUTBOUND',
      sender: { in: ['AI', 'AGENT'] },
      agentName: { not: 'Phone' },
      status: 'SENT',
      createdAt: { gte: startOfToday() },
    },
  });
}

export async function instanceStats(instanceId: string) {
  const [unread, human, sentToday] = await Promise.all([
    prisma.chat.aggregate({ where: { instanceId }, _sum: { unreadCount: true } }),
    prisma.chat.count({ where: { instanceId, isAiActive: false } }),
    countSentToday(instanceId),
  ]);
  return { unreadCount: unread._sum.unreadCount ?? 0, humanChats: human, sentToday };
}

export async function emitInstance(instanceId: string) {
  const inst = await prisma.instance.findUnique({ where: { id: instanceId } });
  if (inst) emit('instance:update', toInstanceDTO(inst, await instanceStats(instanceId)));
}

export async function loadChatDTO(chatId: string) {
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    include: { orders: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } } },
  });
  return chat ? toChatDTO(chat) : null;
}

async function emitChat(chatId: string) {
  const dto = await loadChatDTO(chatId);
  if (dto) emit('chat:upsert', dto);
  return dto;
}

// ─── Persistence helpers ─────────────────────────────────────────────────

async function saveMedia(base64: string, mimetype: string): Promise<string> {
  const ext = mimetype.includes('ogg') || mimetype.includes('opus') ? 'ogg' : mimetype.includes('mpeg') ? 'mp3' : mimetype.includes('mp4') ? 'm4a' : mimetype.includes('wav') ? 'wav' : 'bin';
  const file = `${randomUUID()}.${ext}`;
  await fs.mkdir(config.mediaDir, { recursive: true });
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  await fs.writeFile(path.join(config.mediaDir, file), Buffer.from(clean, 'base64'));
  return `/media/${file}`;
}

async function addMessage(
  chat: Chat,
  data: Omit<Parameters<typeof prisma.message.create>[0]['data'], 'chat' | 'chatId'>,
  opts: { countUnread?: boolean } = {},
): Promise<Message> {
  const message = await prisma.message.create({ data: { ...data, chatId: chat.id } as never });
  await prisma.chat.update({
    where: { id: chat.id },
    data: {
      lastMessageAt: message.createdAt,
      lastMessagePreview: previewFor(message),
      ...(opts.countUnread ? { unreadCount: { increment: 1 } } : {}),
    },
  });
  emit('chat:message', toMessageDTO(message, chat.instanceId));
  await emitChat(chat.id);
  return message;
}

async function updateMessage(message: Message, instanceId: string, data: Partial<Message>): Promise<Message> {
  const updated = await prisma.message.update({ where: { id: message.id }, data });
  emit('message:update', toMessageDTO(updated, instanceId));
  return updated;
}

// ─── Outbound ────────────────────────────────────────────────────────────

export async function sendOutbound(params: {
  chat: Chat;
  instance: Instance;
  text: string;
  sender: Extract<MessageSender, 'AI' | 'AGENT'>;
  agentName?: string | null;
  orderId?: string | null;
}): Promise<Message> {
  const { chat, instance, text, sender } = params;
  const msg = await addMessage(chat, {
    direction: 'OUTBOUND',
    sender,
    type: 'TEXT',
    text,
    status: 'PENDING',
    agentName: params.agentName ?? null,
    orderId: params.orderId ?? null,
  });
  try {
    let externalId: string | null;
    if (instance.isDemo) {
      externalId = `DEMO-${randomUUID()}`;
    } else {
      // Reply-only window + daily cap, then one send at a time per number.
      const fresh = await prisma.instance.findUniqueOrThrow({ where: { id: instance.id } });
      await assertSendAllowed(fresh, chat);
      externalId = await inSendLane(instance.id, () =>
        evolution.sendText(instance.instanceName, instance.token, jidToPhone(chat.remoteJid), text),
      );
    }
    const sent = await updateMessage(msg, chat.instanceId, { status: 'SENT', externalId });
    if (!instance.isDemo) await emitInstance(instance.id); // refresh "sent today"
    return sent;
  } catch (err) {
    if (err instanceof SendBlockedError) {
      log.warn(`send blocked on ${instance.instanceName} (${err.code}): ${err.message}`);
      if (err.code === 'DAILY_LIMIT') await warnDailyLimit(instance);
    } else {
      log.error(`sendText failed on ${instance.instanceName}`, err);
    }
    return await updateMessage(msg, chat.instanceId, { status: 'FAILED', error: (err as Error).message.slice(0, 500) });
  }
}

const dailyLimitWarned = new Map<string, string>();
async function warnDailyLimit(instance: Instance) {
  const today = new Date().toDateString();
  if (dailyLimitWarned.get(instance.id) === today) return;
  dailyLimitWarned.set(instance.id, today);
  emit('instance:alert', {
    instanceId: instance.id,
    displayName: instance.displayName,
    code: null,
    severity: 'warning',
    title: `${instance.displayName} hit its daily message limit`,
    detail: `No more WhatsApp messages will be sent from this number today (limit ${instance.dailySendLimit}). Customers' messages still arrive.`,
  });
}

// ─── Takeover state machine ─────────────────────────────────────────────

export async function setAiActive(chatId: string, isAiActive: boolean, agentName: string | null, note?: string) {
  const chat = await prisma.chat.findUnique({ where: { id: chatId } });
  if (!chat) throw new Error('Chat not found');
  if (chat.isAiActive === isAiActive) return chat;

  const updated = await prisma.chat.update({
    where: { id: chatId },
    data: isAiActive
      ? { isAiActive: true, takeoverBy: null, takeoverAt: null }
      : { isAiActive: false, takeoverBy: agentName, takeoverAt: new Date() },
  });
  await addMessage(updated, {
    direction: 'OUTBOUND',
    sender: 'SYSTEM',
    type: 'SYSTEM',
    text: note ?? (isAiActive ? `AI bot resumed${agentName ? ` by ${agentName}` : ''}` : `Human takeover${agentName ? ` by ${agentName}` : ''}`),
    status: 'SENT',
  });
  await emitInstance(chat.instanceId);
  return updated;
}

// ─── Orders ──────────────────────────────────────────────────────────────

async function upsertOrderFromAi(chat: Chat, payload: AiOrderPayload) {
  const items = (payload.items ?? []).filter((i) => i && i.name).map((i) => ({
    name: String(i.name),
    quantity: Number(i.quantity) || 1,
    unitPrice: Number(i.unitPrice) || 0,
    ...(i.notes ? { notes: String(i.notes) } : {}),
  }));
  const subtotal = Math.round(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0) * 100) / 100;
  const deliveryFee = Number(payload.deliveryFee ?? 0);
  const status: OrderStatus = ORDER_STATUSES.includes(payload.status as OrderStatus)
    ? (payload.status as OrderStatus)
    : 'PENDING_CONFIRMATION';
  const data = {
    items: JSON.stringify(items),
    deliveryAddress: payload.deliveryAddress ?? null,
    notes: payload.notes ?? null,
    currency: payload.currency ?? 'USD',
    subtotal,
    deliveryFee,
    total: payload.total != null ? Number(payload.total) : subtotal + deliveryFee,
    status,
    raw: JSON.stringify(payload),
  };

  // Update the chat's open order, or start a new one.
  const open = await prisma.order.findFirst({
    where: { chatId: chat.id, status: { in: ['DRAFT', 'PENDING_CONFIRMATION'] } },
    orderBy: { createdAt: 'desc' },
  });
  const order = open
    ? await prisma.order.update({ where: { id: open.id }, data })
    : await prisma.order.create({ data: { ...data, chatId: chat.id } });
  emit('order:update', toOrderDTO(order, chat.instanceId));
  return order;
}

// ─── AI turn ─────────────────────────────────────────────────────────────

async function buildAiRequest(chat: Chat, instance: Instance, inbound: Message): Promise<AiChatRequest> {
  const history = await prisma.message.findMany({
    where: { chatId: chat.id, id: { not: inbound.id }, sender: { in: ['CUSTOMER', 'AI', 'AGENT'] } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  const current = await prisma.order.findFirst({ where: { chatId: chat.id }, orderBy: { createdAt: 'desc' } });
  const currentDto = current ? toOrderDTO(current, chat.instanceId) : null;
  const { raw: _raw, ...currentOrder } = currentDto ?? ({} as never);

  return {
    sessionId: chat.id,
    instanceName: instance.instanceName,
    restaurantName: instance.displayName,
    customer: { jid: chat.remoteJid, phone: jidToPhone(chat.remoteJid), name: chat.customerName },
    message: {
      type: inbound.type === 'AUDIO' ? 'AUDIO' : 'TEXT',
      text: (inbound.type === 'AUDIO' ? inbound.transcript : inbound.text) ?? '',
      isTranscribed: inbound.type === 'AUDIO',
    },
    history: history
      .reverse()
      .map((m) => ({
        role: m.sender === 'CUSTOMER' ? ('user' as const) : ('assistant' as const),
        content: (m.type === 'AUDIO' ? m.transcript : m.text) ?? '',
      }))
      .filter((m) => m.content),
    currentOrder: currentDto ? currentOrder : null,
  };
}

async function raiseHumanAlert(chat: Chat, instance: Instance, message: Message, reason: HumanAlert['reason']) {
  const dto = await loadChatDTO(chat.id);
  if (!dto) return;
  emit('alert:human', { chat: dto, message: toMessageDTO(message, chat.instanceId), instanceName: instance.displayName, reason });
}

async function runAiTurn(chat: Chat, instance: Instance, inbound: Message) {
  const req = await buildAiRequest(chat, instance, inbound);
  if (!req.message.text.trim()) return;

  emit('ai:typing', { chatId: chat.id, typing: true });
  try {
    const res = await askAiBot(req);

    // Staff may have taken over while the bot was thinking — drop the reply.
    const fresh = await prisma.chat.findUnique({ where: { id: chat.id }, include: { instance: { select: { aiMode: true } } } });
    if (!config.aiEnabled || !fresh?.isAiActive || fresh.instance.aiMode === 'OFF') {
      log.info(`chat ${chat.id} taken over during AI turn; discarding bot reply`);
      return;
    }

    const order = res.order && Array.isArray(res.order.items) ? await upsertOrderFromAi(fresh, res.order) : null;
    const replies = (Array.isArray(res.reply) ? res.reply : [res.reply]).map((r) => String(r ?? '').trim()).filter(Boolean);
    for (const text of replies) {
      await sendOutbound({ chat: fresh, instance, text, sender: 'AI', orderId: order?.id ?? null });
    }
    if (order) await emitChat(chat.id);

    if (res.handoff) {
      await setAiActive(chat.id, false, null, 'AI bot requested a human agent');
      await raiseHumanAlert(fresh, instance, inbound, 'BOT_HANDOFF');
    }
  } catch (err) {
    await addMessage(chat, {
      direction: 'OUTBOUND',
      sender: 'SYSTEM',
      type: 'SYSTEM',
      text: `AI bot error: ${(err as Error).message.slice(0, 200)} — a human should reply.`,
      status: 'FAILED',
    });
    await raiseHumanAlert(chat, instance, inbound, 'BOT_ERROR');
  } finally {
    emit('ai:typing', { chatId: chat.id, typing: false });
  }
}

// ─── Inbound ─────────────────────────────────────────────────────────────

async function processAudio(chat: Chat, instance: Instance, message: Message, audio: NonNullable<InboundMessage['audio']>, devHint?: string) {
  try {
    let base64 = audio.base64;
    let mimetype = audio.mimetype;
    if (!base64 && evolution.enabled && !instance.isDemo && message.externalId) {
      const media = await evolution.getBase64FromMediaMessage(instance.instanceName, instance.token, message.externalId);
      base64 = media?.base64 ?? null;
      mimetype = media?.mimetype ?? mimetype;
    }
    let mediaPath: string | null = null;
    if (base64) {
      mediaPath = await saveMedia(base64, mimetype);
      message = await updateMessage(message, chat.instanceId, { mediaUrl: mediaPath, mediaMime: mimetype });
    }
    // The STT service needs an absolute, fetchable URL.
    const mediaUrl = mediaPath ? `${config.PUBLIC_URL}${mediaPath}` : audio.url ?? '';
    if (!mediaUrl && config.STT_SERVICE_URL) throw new Error('No downloadable media for voice note');

    const transcript = await transcribeAudio(mediaUrl, { mimetype, devHint });
    message = await updateMessage(message, chat.instanceId, { transcript: transcript.text, transcriptStatus: 'DONE' });
    await prisma.chat.update({ where: { id: chat.id }, data: { lastMessagePreview: previewFor(message) } });
    await emitChat(chat.id);
    return message;
  } catch (err) {
    log.error('voice note processing failed', err);
    return updateMessage(message, chat.instanceId, { transcriptStatus: 'FAILED', error: (err as Error).message.slice(0, 300) });
  }
}

// ─── Hidden-number (@lid) resolution ─────────────────────────────────────

const picPath = (url: string | null) => (url ? url.split('?')[0] : null);

async function saveAlias(instanceId: string, lid: string, phoneJid: string) {
  await prisma.jidAlias.upsert({
    where: { instanceId_lid: { instanceId, lid } },
    create: { instanceId, lid, phoneJid },
    update: { phoneJid },
  });
}

/**
 * WhatsApp sometimes identifies a person by a hidden @lid ID (always for calls) instead of their phone number.
 * Map it to the phone JID so messages and calls land in one chat: learned aliases first, then Evolution's contact
 * list (same name AND same profile picture, exactly one match). Returns the input unchanged if unresolved.
 */
export async function resolveJid(instance: Instance, jid: string): Promise<string> {
  if (!jid.endsWith('@lid')) return jid;
  const known = await prisma.jidAlias.findUnique({ where: { instanceId_lid: { instanceId: instance.id, lid: jid } } });
  if (known) return known.phoneJid;
  if (instance.isDemo || !evolution.enabled) return jid;
  try {
    const [self] = await evolution.findContacts(instance.instanceName, instance.token, { remoteJid: jid });
    const pic = picPath(self?.profilePicUrl ?? null);
    if (!self?.pushName || !pic) return jid;
    const same = await evolution.findContacts(instance.instanceName, instance.token, { pushName: self.pushName });
    const matches = same.filter((c) => c.remoteJid.endsWith('@s.whatsapp.net') && picPath(c.profilePicUrl) === pic);
    if (matches.length !== 1) return jid;
    await saveAlias(instance.id, jid, matches[0].remoteJid);
    return matches[0].remoteJid;
  } catch (err) {
    log.debug(`could not resolve ${jid}`, err);
    return jid;
  }
}

/** Moves a duplicate @lid chat's history into the phone-number chat and deletes it. */
async function mergeLidChat(instanceId: string, lid: string, phoneJid: string) {
  const dup = await prisma.chat.findUnique({ where: { instanceId_remoteJid: { instanceId, remoteJid: lid } } });
  if (!dup) return;
  const target = await prisma.chat.upsert({
    where: { instanceId_remoteJid: { instanceId, remoteJid: phoneJid } },
    create: { instanceId, remoteJid: phoneJid, customerName: dup.customerName, contactType: dup.contactType, isAiActive: dup.isAiActive },
    update: {},
  });
  await prisma.message.updateMany({ where: { chatId: dup.id }, data: { chatId: target.id } });
  await prisma.order.updateMany({ where: { chatId: dup.id }, data: { chatId: target.id } });
  const last = await prisma.message.findFirst({ where: { chatId: target.id }, orderBy: { createdAt: 'desc' } });
  await prisma.chat.update({
    where: { id: target.id },
    data: {
      unreadCount: { increment: dup.unreadCount },
      ...(last ? { lastMessageAt: last.createdAt, lastMessagePreview: previewFor(last) } : {}),
    },
  });
  await prisma.chat.delete({ where: { id: dup.id } });
  emit('chat:removed', { id: dup.id, instanceId });
  await emitChat(target.id);
  await emitInstance(instanceId);
}

/** At startup: merge any existing @lid chats that can now be resolved to a phone number. */
export async function reconcileLidChats() {
  const lids = await prisma.chat.findMany({ where: { remoteJid: { endsWith: '@lid' } }, include: { instance: true } });
  for (const c of lids) {
    const phone = await resolveJid(c.instance, c.remoteJid);
    if (phone !== c.remoteJid) {
      log.info(`merging hidden-number chat ${c.remoteJid} into ${phone}`);
      await mergeLidChat(c.instanceId, c.remoteJid, phone);
    }
  }
}

// ─── Ignore list ─────────────────────────────────────────────────────────

/** True if this number is on the ignore list for this account (or for all accounts). */
export async function isIgnored(instanceId: string, jidOrPhone: string): Promise<boolean> {
  const phone = normalizePhone(jidOrPhone);
  if (!phone) return false;
  const hit = await prisma.ignoredContact.findFirst({ where: { phone, OR: [{ instanceId }, { instanceId: null }] }, select: { id: true } });
  return Boolean(hit);
}

/** Deletes chats (with messages & orders) for an ignored number and tells dashboards to drop them. */
export async function removeChatsForPhone(phone: string, instanceId: string | null): Promise<number> {
  const chats = await prisma.chat.findMany({ where: instanceId ? { instanceId } : {}, select: { id: true, instanceId: true, remoteJid: true } });
  const matches = chats.filter((c) => normalizePhone(c.remoteJid) === phone);
  for (const c of matches) {
    await prisma.chat.delete({ where: { id: c.id } });
    emit('chat:removed', { id: c.id, instanceId: c.instanceId });
  }
  for (const id of new Set(matches.map((c) => c.instanceId))) await emitInstance(id);
  return matches.length;
}

// ─── Contact classification (for aiMode = NEW_CONTACTS) ─────────────────

/**
 * EXISTING if Evolution holds an earlier message with this contact (history synced at pairing or prior traffic).
 * Fails safe: if the lookup errors, the contact is treated as EXISTING so the bot doesn't talk to someone it shouldn't.
 */
async function classifyContact(instance: Instance, inbound: InboundMessage): Promise<ContactType> {
  if (instance.isDemo || !evolution.enabled) return 'NEW';
  try {
    const before = Math.floor(inbound.timestamp.getTime() / 1000);
    const jids = [...new Set([inbound.rawRemoteJid, inbound.remoteJid])];
    for (const jid of jids) {
      if (await evolution.hasEarlierMessages(instance.instanceName, instance.token, jid, before, inbound.externalId)) return 'EXISTING';
    }
    return 'NEW';
  } catch (err) {
    log.warn(`contact lookup failed for ${inbound.remoteJid} on ${instance.instanceName} — treating as existing`, err);
    return 'EXISTING';
  }
}

// ─── Inbound ─────────────────────────────────────────────────────────────

/**
 * A fromMe webhook may be the echo of a message MultiBite itself just sent (the webhook can beat the
 * sendText response). Match it to our PENDING outbound message instead of treating it as a phone reply.
 */
async function claimOwnEcho(chatId: string, inbound: InboundMessage): Promise<boolean> {
  if (!inbound.text) return false;
  const pending = await prisma.message.findFirst({
    where: {
      chatId,
      direction: 'OUTBOUND',
      sender: { in: ['AI', 'AGENT'] },
      agentName: { not: 'Phone' },
      text: inbound.text,
      OR: [{ status: 'PENDING' }, { externalId: null }],
      createdAt: { gt: new Date(Date.now() - 2 * 60_000) },
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!pending) return false;
  await prisma.message.update({ where: { id: pending.id }, data: { externalId: inbound.externalId } }).catch(() => undefined);
  return true;
}

export async function handleInbound(instanceName: string, inbound: InboundMessage) {
  const instance = await prisma.instance.findUnique({ where: { instanceName } });
  if (!instance) {
    log.warn(`webhook for unknown instance "${instanceName}" — ignoring`);
    return;
  }
  if (inbound.rawRemoteJid.endsWith('@lid') && inbound.remoteJid.endsWith('@s.whatsapp.net')) {
    await saveAlias(instance.id, inbound.rawRemoteJid, inbound.remoteJid).catch(() => undefined);
    await mergeLidChat(instance.id, inbound.rawRemoteJid, inbound.remoteJid).catch((e) => log.warn('lid merge failed', e));
  } else if (inbound.remoteJid.endsWith('@lid')) {
    inbound.remoteJid = await resolveJid(instance, inbound.remoteJid);
  }
  if (await isIgnored(instance.id, inbound.remoteJid)) {
    log.debug(`dropped message from ignored contact ${normalizePhone(inbound.remoteJid)} on ${instanceName}`);
    return;
  }

  return enqueue(`${instance.id}:${inbound.remoteJid}`, async () => {
    let chat = await prisma.chat.findUnique({
      where: { instanceId_remoteJid: { instanceId: instance.id, remoteJid: inbound.remoteJid } },
    });
    let newChatNote: string | null = null;

    if (!chat) {
      if (inbound.fromMe) {
        // Staff started this conversation from the phone — it's theirs, not the bot's.
        chat = await prisma.chat.create({
          data: {
            instanceId: instance.id,
            remoteJid: inbound.remoteJid,
            contactType: 'EXISTING',
            isAiActive: !instance.autoTakeoverOnPhoneReply,
            ...(instance.autoTakeoverOnPhoneReply ? { takeoverBy: 'Phone', takeoverAt: new Date() } : {}),
          },
        });
      } else {
        const contactType = config.aiEnabled ? await classifyContact(instance, inbound) : 'EXISTING';
        const aiOn = config.aiEnabled && (instance.aiMode !== 'NEW_CONTACTS' || contactType === 'NEW');
        chat = await prisma.chat.create({
          data: {
            instanceId: instance.id,
            remoteJid: inbound.remoteJid,
            customerName: inbound.pushName,
            contactType,
            isAiActive: aiOn,
            ...(aiOn ? {} : { takeoverBy: 'Auto', takeoverAt: new Date() }),
          },
        });
        if (!aiOn) {
          newChatNote = config.aiEnabled
            ? 'Existing contact — sent to a human (this account only uses the AI for new contacts)'
            : null; // AI bot is disabled instance-wide; no need to explain a "new contact" rule that isn't in effect.
        }
      }
    } else if (!inbound.fromMe && inbound.pushName && inbound.pushName !== chat.customerName) {
      chat = await prisma.chat.update({ where: { id: chat.id }, data: { customerName: inbound.pushName } });
    }

    // De-duplicate webhook retries and echoes of messages we sent ourselves.
    const dup = await prisma.message.findFirst({ where: { chatId: chat.id, externalId: inbound.externalId } });
    if (dup) return;

    if (inbound.fromMe) {
      if (await claimOwnEcho(chat.id, inbound)) return;
      // Sent from the restaurant's phone / WhatsApp Business app directly.
      await addMessage(chat, {
        externalId: inbound.externalId,
        direction: 'OUTBOUND',
        sender: 'AGENT',
        type: inbound.type,
        text: inbound.text,
        status: 'SENT',
        agentName: 'Phone',
        // WhatsApp timestamps have 1s resolution; use receipt time for live messages so ordering stays correct,
        // but keep the original time for backlog delivered after a reconnect.
        createdAt: Date.now() - inbound.timestamp.getTime() < 5 * 60_000 ? new Date() : inbound.timestamp,
      });
      if (instance.autoTakeoverOnPhoneReply && chat.isAiActive) {
        await setAiActive(chat.id, false, 'Phone', 'AI paused — staff replied from the phone');
      }
      return;
    }

    if (newChatNote) {
      await addMessage(chat, { direction: 'OUTBOUND', sender: 'SYSTEM', type: 'SYSTEM', text: newChatNote, status: 'SENT' });
    }

    let message = await addMessage(
      chat,
      {
        externalId: inbound.externalId,
        direction: 'INBOUND',
        sender: 'CUSTOMER',
        type: inbound.type,
        text: inbound.text,
        status: 'RECEIVED',
        mediaMime: inbound.audio?.mimetype ?? null,
        mediaSeconds: inbound.audio?.seconds ?? null,
        transcriptStatus: inbound.type === 'AUDIO' ? 'PENDING' : null,
      },
      { countUnread: true },
    );
    await emitInstance(instance.id);

    if (inbound.type === 'AUDIO' && inbound.audio) {
      message = await processAudio(chat, instance, message, inbound.audio, inbound.devTranscriptHint);
    }

    const current = await prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
    const freshInstance = await prisma.instance.findUniqueOrThrow({ where: { id: instance.id } });
    if (!config.aiEnabled || !current.isAiActive || freshInstance.aiMode === 'OFF') {
      // AI bot disabled server-wide, human takeover, or AI switched off for this account: alert the dashboard.
      await raiseHumanAlert(current, instance, message, 'TAKEOVER_MESSAGE');
      return;
    }
    if (inbound.type === 'TEXT' || (inbound.type === 'AUDIO' && message.transcriptStatus === 'DONE')) {
      await runAiTurn(current, instance, message);
    } else if (inbound.type === 'AUDIO') {
      await raiseHumanAlert(current, instance, message, 'BOT_ERROR');
    }
  });
}

// ─── Calls (Evolution CALL webhook) ──────────────────────────────────────

const callText = (status: string, video: boolean) => {
  const kind = video ? 'video' : 'voice';
  switch (status) {
    case 'RINGING': return `Incoming ${kind} call…`;
    case 'ANSWERED': return `${kind[0].toUpperCase()}${kind.slice(1)} call in progress`;
    case 'MISSED': return `Missed ${kind} call`;
    case 'DECLINED': return `Declined ${kind} call`;
    default: return `${kind[0].toUpperCase()}${kind.slice(1)} call`;
  }
};

/** Logs incoming WhatsApp calls in the customer's chat and alerts staff. Calls are answered on the restaurant phone. */
export async function handleCall(instanceName: string, call: InboundCall) {
  const instance = await prisma.instance.findUnique({ where: { instanceName } });
  if (!instance || call.isGroup) return;
  const lid = call.from;
  call = { ...call, from: await resolveJid(instance, call.from) };
  if (lid !== call.from) await mergeLidChat(instance.id, lid, call.from).catch((e) => log.warn('lid merge failed', e));
  if (await isIgnored(instance.id, call.from)) return;

  return enqueue(`${instance.id}:${call.from}`, async () => {
    let chat = await prisma.chat.findUnique({ where: { instanceId_remoteJid: { instanceId: instance.id, remoteJid: call.from } } });
    if (!chat) {
      const aiOn = config.aiEnabled && instance.aiMode === 'ALL';
      chat = await prisma.chat.create({
        data: { instanceId: instance.id, remoteJid: call.from, isAiActive: aiOn, ...(aiOn ? {} : { takeoverBy: 'Auto', takeoverAt: new Date() }) },
      });
    }
    const existing = await prisma.message.findFirst({ where: { chatId: chat.id, callId: call.id } });
    if (existing && ['ENDED', 'MISSED', 'DECLINED'].includes(existing.callStatus ?? '')) return;
    const video = call.isVideo;

    if (call.status === 'offer' || call.status === 'ringing') {
      if (existing) return;
      await addMessage(chat, {
        direction: 'INBOUND', sender: 'CUSTOMER', type: 'CALL', text: callText('RINGING', video),
        status: 'RECEIVED', callId: call.id, callStatus: 'RINGING',
      });
      emit('call:incoming', {
        callId: call.id, instanceId: instance.id, instanceName: instance.displayName, chatId: chat.id,
        callerName: chat.customerName, phone: jidToPhone(call.from), isVideo: video,
      });
      log.info(`incoming ${video ? 'video' : 'voice'} call ${call.id} on ${instanceName}`);
      return;
    }

    const base = existing ?? (await addMessage(chat, {
      direction: 'INBOUND', sender: 'CUSTOMER', type: 'CALL', text: callText('RINGING', video),
      status: 'RECEIVED', callId: call.id, callStatus: 'RINGING',
    }));

    if (call.status === 'accept') {
      await updateMessage(base, chat.instanceId, { callStatus: 'ANSWERED', callAnsweredAt: new Date(), text: callText('ANSWERED', video) });
      return;
    }
    const answeredAt = base.callAnsweredAt;
    const status = answeredAt && call.status === 'terminate' ? 'ENDED' : call.status === 'reject' ? 'DECLINED' : 'MISSED';
    const duration = status === 'ENDED' && answeredAt ? Math.max(1, Math.round((Date.now() - answeredAt.getTime()) / 1000)) : null;
    const updated = await updateMessage(base, chat.instanceId, { callStatus: status, callDurationSec: duration, text: callText(status, video) });
    const fresh = await prisma.chat.update({
      where: { id: chat.id },
      data: { lastMessagePreview: previewFor(updated), ...(status === 'MISSED' ? { unreadCount: { increment: 1 } } : {}) },
    });
    await emitChat(chat.id);
    if (status === 'MISSED') {
      await emitInstance(instance.id);
      await raiseHumanAlert(fresh, instance, updated, 'MISSED_CALL');
    }
  });
}

/**
 * Safety net: if WhatsApp never reports how a call ended, a RINGING entry would stay "Incoming call…" forever. After 2 minutes with no outcome, close it with a neutral label.
 */
export async function expireStaleCalls() {
  const stale = await prisma.message.findMany({
    where: { type: 'CALL', callStatus: 'RINGING', createdAt: { lt: new Date(Date.now() - 2 * 60_000) } },
    include: { chat: true },
  });
  for (const m of stale) {
    const updated = await updateMessage(m, m.chat.instanceId, { callStatus: 'ENDED', text: 'Voice call (outcome not reported)' });
    await prisma.chat.update({ where: { id: m.chatId }, data: { lastMessagePreview: previewFor(updated) } });
    await emitChat(m.chatId);
  }
}

// ─── Account health ─────────────────────────────────────────────────────

const DISCONNECT_INFO: Record<number, { severity: 'warning' | 'critical'; title: string; detail: string }> = {
  401: { severity: 'critical', title: 'was logged out of WhatsApp', detail: 'The linked session was removed (from the phone, or by WhatsApp). Scan a new QR code to reconnect.' },
  403: { severity: 'critical', title: 'was restricted by WhatsApp', detail: 'WhatsApp refused the connection. Check the WhatsApp app on that phone for a notice, and do not keep retrying.' },
  440: { severity: 'warning', title: 'was replaced by another session', detail: 'The same number connected somewhere else. Make sure only one server uses it.' },
};

async function recordDisconnect(instance: Instance, code: number | null) {
  if (code == null) return;
  const info = DISCONNECT_INFO[code];
  await prisma.instance.update({
    where: { id: instance.id },
    data: { lastDisconnectCode: code, lastDisconnectReason: info?.title ?? `code ${code}`, lastDisconnectAt: new Date() },
  });
  if (info) {
    emit('instance:alert', { instanceId: instance.id, displayName: instance.displayName, code, severity: info.severity, title: `${instance.displayName} ${info.title}`, detail: info.detail });
  }
}

// ─── Webhook dispatcher ──────────────────────────────────────────────────

export async function dispatchEvent(ev: ParsedEvent) {
  switch (ev.kind) {
    case 'message':
      return handleInbound(ev.instanceName, ev.message);
    case 'call':
      return handleCall(ev.instanceName, ev.call);
    case 'connection': {
      const inst = await prisma.instance.findUnique({ where: { instanceName: ev.instanceName } });
      if (!inst) return;
      await prisma.instance.update({
        where: { id: inst.id },
        data: { status: ev.state, ...(ev.ownerJid && ev.state === 'open' ? { phoneNumber: jidToPhone(ev.ownerJid) } : {}) },
      });
      log.info(`instance ${ev.instanceName} → ${ev.state}`);
      if (ev.state === 'close') await recordDisconnect(inst, ev.statusReason);
      return emitInstance(inst.id);
    }
    case 'qrcode': {
      const inst = await prisma.instance.findUnique({ where: { instanceName: ev.instanceName } });
      if (!inst) return;
      if (inst.status !== 'connecting') {
        await prisma.instance.update({ where: { id: inst.id }, data: { status: 'connecting' } });
        await emitInstance(inst.id);
      }
      emit('instance:qr', { instanceId: inst.id, instanceName: inst.instanceName, base64: ev.base64, code: ev.code, pairingCode: ev.pairingCode });
      return;
    }
    case 'ignored':
      log.debug(`ignored webhook (${ev.instanceName ?? '?'}): ${ev.reason}`);
  }
}
