import { Router, type Request, type Response, type NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { emit } from '../realtime.js';
import { createLogger } from '../logger.js';
import { evolution, EvolutionError } from '../services/evolution.js';
import { requireRole } from '../auth.js';
import { dispatchEvent, emitInstance, instanceStats, loadChatDTO, removeChatsForPhone, sendOutbound, setAiActive } from '../pipeline.js';
import { parseEvolutionWebhook } from '../webhook/parser.js';
import { normalizePhone, phoneToJid, toChatDTO, toIgnoredDTO, toInstanceDTO, toMessageDTO, toOrderDTO } from '../serialize.js';
import { AI_MODES, ORDER_STATUSES, type MetaDTO, type OrderStatus } from '../../shared/types.js';

const log = createLogger('api');
export const apiRouter = Router();

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  return r.data;
}

async function getInstance(id: string) {
  const inst = await prisma.instance.findUnique({ where: { id } });
  if (!inst) throw new HttpError(404, 'Instance not found');
  return inst;
}

async function getChat(id: string) {
  const chat = await prisma.chat.findUnique({ where: { id }, include: { instance: true } });
  if (!chat) throw new HttpError(404, 'Chat not found');
  return chat;
}

// ─── Meta ────────────────────────────────────────────────────────────────

apiRouter.get('/meta', (_req, res) => {
  const meta: MetaDTO = {
    demoMode: config.demoMode,
    maxInstances: config.MAX_INSTANCES,
    evolutionConfigured: !config.demoMode,
    sttConfigured: Boolean(config.STT_SERVICE_URL),
    aiBotConfigured: Boolean(config.AI_BOT_URL),
    aiEnabled: config.aiEnabled,
    version: config.version,
  };
  res.json(meta);
});

// ─── Instances ───────────────────────────────────────────────────────────

apiRouter.get('/instances', async (_req, res) => {
  const list = await prisma.instance.findMany({ orderBy: { createdAt: 'asc' } });
  res.json(await Promise.all(list.map(async (i) => toInstanceDTO(i, await instanceStats(i.id)))));
});

apiRouter.post('/instances', requireRole('ADMIN'), async (req, res) => {
  const body = parse(
    z.object({
      instanceName: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9_-]+$/, 'letters, numbers, - and _ only'),
      displayName: z.string().trim().min(1).max(60),
    }),
    req.body,
  );
  // Demo accounts don't count towards the limit of real WhatsApp numbers.
  const count = await prisma.instance.count({ where: { isDemo: false } });
  if (count >= config.MAX_INSTANCES) throw new HttpError(409, `Maximum of ${config.MAX_INSTANCES} accounts reached`);
  if (await prisma.instance.findUnique({ where: { instanceName: body.instanceName } })) {
    throw new HttpError(409, 'An account with that instance name already exists');
  }

  const created = await evolution.createInstance(body.instanceName);
  await evolution.applySafeSettings(body.instanceName).catch((e) => log.warn('applySafeSettings failed', e));
  const inst = await prisma.instance.create({
    data: {
      instanceName: body.instanceName,
      displayName: body.displayName,
      token: created.token,
      isDemo: config.demoMode,
      status: config.demoMode ? 'open' : 'connecting',
      phoneNumber: config.demoMode ? `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}` : null,
    },
  });
  const dto = toInstanceDTO(inst);
  emit('instance:update', dto);
  if (created.qr) emit('instance:qr', { instanceId: inst.id, instanceName: inst.instanceName, ...created.qr });
  res.status(201).json({ instance: dto, qr: created.qr });
});

apiRouter.delete('/instances/:id', requireRole('ADMIN'), async (req, res) => {
  const inst = await getInstance(String(req.params.id));
  let warning: string | null = null;
  try {
    if (!inst.isDemo) {
      // Log out first so the phone's "Linked devices" list is cleaned up, then delete the instance.
      await evolution.logout(inst.instanceName).catch(() => undefined);
      await evolution.deleteInstance(inst.instanceName);
    }
  } catch (err) {
    // Still remove locally so a dead/unreachable Evolution server can't block cleanup, but tell the user.
    warning = `Removed from MultiBite, but Evolution API could not delete "${inst.instanceName}": ${(err as Error).message}`;
    log.warn(warning);
  }
  await prisma.instance.delete({ where: { id: inst.id } });
  emit('instance:removed', { id: inst.id });
  res.json({ removed: true, warning });
});

apiRouter.get('/instances/:id/qr', async (req, res) => {
  const inst = await getInstance(String(req.params.id));
  const qr = inst.isDemo ? null : await evolution.connect(inst.instanceName);
  if (qr) {
    await prisma.instance.update({ where: { id: inst.id }, data: { status: 'connecting' } });
    await emitInstance(inst.id);
  }
  res.json({ instanceId: inst.id, instanceName: inst.instanceName, base64: qr?.base64 ?? null, code: qr?.code ?? null, pairingCode: qr?.pairingCode ?? null });
});

apiRouter.post('/instances/:id/refresh', async (req, res) => {
  const inst = await getInstance(String(req.params.id));
  if (inst.isDemo) return void res.json({ status: inst.status });
  const status = await evolution.connectionState(inst.instanceName);
  await prisma.instance.update({ where: { id: inst.id }, data: { status } });
  await evolution.setWebhook(inst.instanceName).catch((e) => log.warn('setWebhook failed', e));
  await emitInstance(inst.id);
  res.json({ status });
});

apiRouter.post('/instances/:id/logout', requireRole('ADMIN'), async (req, res) => {
  const inst = await getInstance(String(req.params.id));
  try {
    if (!inst.isDemo) await evolution.logout(inst.instanceName);
  } catch (err) {
    // Evolution answers 400 "instance is not connected" when already logged out — treat as success.
    const notConnected = err instanceof EvolutionError && (err.status === 400 || err.status === 404) && /not connected|does not exist|not found/i.test(err.message);
    if (!notConnected) throw err;
  }
  await prisma.instance.update({ where: { id: inst.id }, data: { status: 'close' } });
  await emitInstance(inst.id);
  res.json({ status: 'close' });
});

// ─── Account settings: AI mode & auto-takeover ──────────────────────────

apiRouter.patch('/instances/:id/settings', requireRole('ADMIN'), async (req, res) => {
  const body = parse(
    z
      .object({
        aiMode: z.enum(AI_MODES).optional(),
        autoTakeoverOnPhoneReply: z.boolean().optional(),
        dailySendLimit: z.number().int().min(10).max(5000).optional(),
      })
      .refine((b) => Object.keys(b).length > 0, 'nothing to update'),
    req.body,
  );
  const inst = await getInstance(String(req.params.id));
  await prisma.instance.update({ where: { id: inst.id }, data: body });
  log.info(`${req.user!.email} updated settings for ${inst.instanceName}: ${JSON.stringify(body)}`);
  await emitInstance(inst.id);
  const fresh = await prisma.instance.findUniqueOrThrow({ where: { id: inst.id } });
  res.json(toInstanceDTO(fresh, await instanceStats(inst.id)));
});

// ─── Ignore list ─────────────────────────────────────────────────────────

/** Entries that apply to this account: its own plus the all-accounts ones. */
apiRouter.get('/instances/:id/ignored', async (req, res) => {
  const inst = await getInstance(String(req.params.id));
  const list = await prisma.ignoredContact.findMany({
    where: { OR: [{ instanceId: inst.id }, { instanceId: null }] },
    orderBy: { createdAt: 'desc' },
  });
  res.json(list.map(toIgnoredDTO));
});

const IgnoreSchema = z.object({
  phone: z.string().trim().min(1),
  label: z.string().trim().max(60).optional(),
  allAccounts: z.boolean().optional(),
});

async function addIgnored(instanceId: string, input: z.infer<typeof IgnoreSchema>, createdBy: string) {
  const phone = normalizePhone(input.phone);
  if (phone.length < 7 || phone.length > 15) throw new HttpError(400, 'Enter a phone number with country code, 7–15 digits');
  const scope = input.allAccounts ? null : instanceId;
  const existing = await prisma.ignoredContact.findFirst({ where: { phone, instanceId: scope } });
  const entry =
    existing ??
    (await prisma.ignoredContact.create({ data: { phone, instanceId: scope, label: input.label || null, createdBy } }));
  const removedChats = await removeChatsForPhone(phone, scope);
  return { entry: toIgnoredDTO(entry), removedChats };
}

apiRouter.post('/instances/:id/ignored', requireRole('ADMIN'), async (req, res) => {
  const body = parse(IgnoreSchema, req.body);
  const inst = await getInstance(String(req.params.id));
  res.status(201).json(await addIgnored(inst.id, body, req.user!.name));
});

/** Ignore the customer of an existing chat (removes the chat from the inbox). */
apiRouter.post('/chats/:id/ignore', requireRole('ADMIN'), async (req, res) => {
  const body = parse(z.object({ label: z.string().trim().max(60).optional(), allAccounts: z.boolean().optional() }), req.body);
  const chat = await getChat(String(req.params.id));
  res.status(201).json(
    await addIgnored(chat.instanceId, { phone: chat.remoteJid, label: body.label || chat.customerName || undefined, allAccounts: body.allAccounts }, req.user!.name),
  );
});

apiRouter.delete('/ignored/:id', requireRole('ADMIN'), async (req, res) => {
  const deleted = await prisma.ignoredContact.deleteMany({ where: { id: String(req.params.id) } });
  if (!deleted.count) throw new HttpError(404, 'Entry not found');
  res.status(204).end();
});

// ─── Chats ───────────────────────────────────────────────────────────────

apiRouter.get('/instances/:id/chats', async (req, res) => {
  await getInstance(req.params.id);
  const filter = (req.query.filter as string) ?? 'all';
  const q = ((req.query.q as string) ?? '').trim();
  const chats = await prisma.chat.findMany({
    where: {
      instanceId: req.params.id,
      ...(filter === 'ai' ? { isAiActive: true } : filter === 'human' ? { isAiActive: false } : {}),
      ...(q ? { OR: [{ customerName: { contains: q } }, { remoteJid: { contains: q } }, { lastMessagePreview: { contains: q } }] } : {}),
    },
    include: { orders: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } } },
    orderBy: { lastMessageAt: 'desc' },
    take: 300,
  });
  res.json(chats.map(toChatDTO));
});

apiRouter.get('/chats/:id/messages', async (req, res) => {
  const chat = await getChat(req.params.id);
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const before = req.query.before ? new Date(String(req.query.before)) : undefined;
  const messages = await prisma.message.findMany({
    where: { chatId: chat.id, ...(before ? { createdAt: { lt: before } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  res.json(messages.reverse().map((m) => toMessageDTO(m, chat.instanceId)));
});

/** Manual agent reply. Replying while the AI is active automatically switches the chat to human takeover. */
apiRouter.post('/chats/:id/messages', async (req, res) => {
  const body = parse(z.object({ text: z.string().trim().min(1).max(4096) }), req.body);
  const chat = await getChat(req.params.id);
  const agentName = req.user!.name;
  if (chat.isAiActive) await setAiActive(chat.id, false, agentName);
  const fresh = await prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
  const msg = await sendOutbound({ chat: fresh, instance: chat.instance, text: body.text, sender: 'AGENT', agentName });
  res.status(201).json(toMessageDTO(msg, chat.instanceId));
});

apiRouter.patch('/chats/:id/ai', async (req, res) => {
  const body = parse(z.object({ isAiActive: z.boolean() }), req.body);
  const chat = await getChat(req.params.id);
  await setAiActive(chat.id, body.isAiActive, req.user!.name);
  res.json(await loadChatDTO(chat.id));
});

apiRouter.post('/chats/:id/read', async (req, res) => {
  const chat = await getChat(req.params.id);
  if (chat.unreadCount > 0) {
    await prisma.chat.update({ where: { id: chat.id }, data: { unreadCount: 0 } });
    const dto = await loadChatDTO(chat.id);
    if (dto) emit('chat:upsert', dto);
    await emitInstance(chat.instanceId);
  }
  res.json({ ok: true });
});

// ─── Orders ──────────────────────────────────────────────────────────────

apiRouter.get('/chats/:id/orders', async (req, res) => {
  const chat = await getChat(req.params.id);
  const orders = await prisma.order.findMany({ where: { chatId: chat.id }, orderBy: { createdAt: 'desc' }, take: 20 });
  res.json(orders.map((o) => toOrderDTO(o, chat.instanceId)));
});

const STATUS_MESSAGES: Partial<Record<OrderStatus, string>> = {
  SENT_TO_KITCHEN: '👨‍🍳 Your order has been confirmed and sent to the kitchen!',
  OUT_FOR_DELIVERY: '🛵 Your order is on its way!',
  COMPLETED: '✅ Your order has been delivered. Enjoy your meal!',
  CANCELLED: '❌ Your order has been cancelled. Reply here if you have any questions.',
};

apiRouter.patch('/orders/:id', async (req, res) => {
  const body = parse(
    z.object({
      status: z.enum(ORDER_STATUSES),
      notifyCustomer: z.boolean().optional(),
    }),
    req.body,
  );
  const existing = await prisma.order.findUnique({ where: { id: req.params.id }, include: { chat: { include: { instance: true } } } });
  if (!existing) throw new HttpError(404, 'Order not found');
  const order = await prisma.order.update({ where: { id: existing.id }, data: { status: body.status } });
  emit('order:update', toOrderDTO(order, existing.chat.instanceId));
  const chatDto = await loadChatDTO(existing.chatId);
  if (chatDto) emit('chat:upsert', chatDto);

  const note = STATUS_MESSAGES[body.status];
  if (body.notifyCustomer && note) {
    await sendOutbound({ chat: existing.chat, instance: existing.chat.instance, text: note, sender: 'AGENT', agentName: req.user!.name, orderId: order.id });
  }
  res.json(toOrderDTO(order, existing.chat.instanceId));
});

// ─── Dev / demo simulator ────────────────────────────────────────────────

/** Builds a short, audible WAV "voice note" so simulated audio bubbles are playable. */
function demoWavBase64(seconds: number): string {
  const rate = 8000;
  const n = Math.floor(rate * seconds);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.sin(Math.PI * (t / seconds)) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t));
    const s = env * 0.25 * (Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 330 * t));
    buf.writeInt16LE(Math.max(-1, Math.min(1, s)) * 32767, 44 + i * 2);
  }
  return buf.toString('base64');
}

apiRouter.post('/dev/simulate', async (req, res) => {
  const simulateAllowed = !config.isProd || config.demoMode;
  const body = parse(
    z.object({
      instanceId: z.string().min(1),
      phone: z.string().trim().regex(/^\+?\d{7,15}$/, 'phone must be 7–15 digits'),
      name: z.string().trim().max(60).optional(),
      kind: z.enum(['text', 'audio']),
      text: z.string().trim().min(1).max(2000),
      fromMe: z.boolean().optional(),
    }),
    req.body,
  );
  const inst = await getInstance(body.instanceId);
  if (!simulateAllowed && !inst.isDemo) throw new HttpError(403, 'Simulator only works on demo accounts in production');
  const seconds = Math.min(12, Math.max(2, Math.round(body.text.split(/\s+/).length / 2.5)));

  // Build an Evolution-shaped webhook so the exact production code path is exercised.
  const payload = {
    event: 'messages.upsert',
    instance: inst.instanceName,
    data: {
      key: { remoteJid: phoneToJid(body.phone), fromMe: Boolean(body.fromMe), id: `SIM${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}` },
      pushName: body.name || null,
      messageType: body.kind === 'text' ? 'conversation' : 'audioMessage',
      messageTimestamp: Math.floor(Date.now() / 1000),
      message:
        body.kind === 'text'
          ? { conversation: body.text }
          : { audioMessage: { mimetype: 'audio/wav', seconds, ptt: true }, base64: demoWavBase64(seconds) },
    },
  };
  const events = parseEvolutionWebhook(payload);
  for (const ev of events) {
    if (ev.kind === 'message' && body.kind === 'audio') ev.message.devTranscriptHint = body.text;
    dispatchEvent(ev).catch((err) => log.error('simulate failed', err));
  }
  res.status(202).json({ accepted: true });
});

// ─── Error handler ───────────────────────────────────────────────────────

apiRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
  if (err instanceof EvolutionError) return void res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({ error: err.message });
  log.error('unhandled API error', err);
  res.status(500).json({ error: 'Internal server error' });
});
