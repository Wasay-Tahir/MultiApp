import type { Chat, IgnoredContact, Instance, Message, Order } from '@prisma/client';
import type {
  AiMode,
  ChatDTO,
  ConnectionStatus,
  ContactType,
  IgnoredContactDTO,
  InstanceDTO,
  MessageDTO,
  OrderDTO,
  OrderItem,
  OrderStatus,
} from '../shared/types.js';

export function jidToPhone(jid: string): string {
  return jid.split('@')[0].split(':')[0];
}

export function phoneToJid(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `${digits}@s.whatsapp.net`;
}

export function toInstanceDTO(
  i: Instance,
  stats: { unreadCount: number; humanChats: number; sentToday?: number } = { unreadCount: 0, humanChats: 0 },
): InstanceDTO {
  return {
    id: i.id,
    instanceName: i.instanceName,
    displayName: i.displayName,
    phoneNumber: i.phoneNumber,
    profilePic: i.profilePic,
    status: i.status as ConnectionStatus,
    isDemo: i.isDemo,
    aiMode: i.aiMode as AiMode,
    autoTakeoverOnPhoneReply: i.autoTakeoverOnPhoneReply,
    dailySendLimit: i.dailySendLimit,
    sentToday: stats.sentToday ?? 0,
    lastDisconnect: i.lastDisconnectAt
      ? { code: i.lastDisconnectCode, reason: i.lastDisconnectReason, at: i.lastDisconnectAt.toISOString() }
      : null,
    unreadCount: stats.unreadCount,
    humanChats: stats.humanChats,
    createdAt: i.createdAt.toISOString(),
  };
}

export function toChatDTO(c: Chat & { orders?: Pick<Order, 'status'>[] }): ChatDTO {
  return {
    id: c.id,
    instanceId: c.instanceId,
    remoteJid: c.remoteJid,
    phone: jidToPhone(c.remoteJid),
    customerName: c.customerName,
    isAiActive: c.isAiActive,
    contactType: (c.contactType as ContactType | null) ?? null,
    takeoverBy: c.takeoverBy,
    takeoverAt: c.takeoverAt?.toISOString() ?? null,
    unreadCount: c.unreadCount,
    lastMessageAt: c.lastMessageAt.toISOString(),
    lastMessagePreview: c.lastMessagePreview,
    activeOrderStatus: (c.orders?.[0]?.status as OrderStatus | undefined) ?? null,
  };
}

export function toMessageDTO(m: Message, instanceId: string): MessageDTO {
  return {
    id: m.id,
    chatId: m.chatId,
    instanceId,
    externalId: m.externalId,
    direction: m.direction as MessageDTO['direction'],
    sender: m.sender as MessageDTO['sender'],
    type: m.type as MessageDTO['type'],
    text: m.text,
    transcript: m.transcript,
    transcriptStatus: m.transcriptStatus as MessageDTO['transcriptStatus'],
    mediaUrl: m.mediaUrl,
    mediaMime: m.mediaMime,
    mediaSeconds: m.mediaSeconds,
    status: m.status as MessageDTO['status'],
    error: m.error,
    agentName: m.agentName,
    orderId: m.orderId,
    callStatus: (m.callStatus as MessageDTO['callStatus']) ?? null,
    callDurationSec: m.callDurationSec,
    createdAt: m.createdAt.toISOString(),
  };
}

function safeJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toOrderDTO(o: Order, instanceId: string): OrderDTO {
  return {
    id: o.id,
    chatId: o.chatId,
    instanceId,
    items: safeJson<OrderItem[]>(o.items, []),
    deliveryAddress: o.deliveryAddress,
    notes: o.notes,
    currency: o.currency,
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    total: o.total,
    status: o.status as OrderStatus,
    raw: safeJson<unknown>(o.raw, null),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}

export function toIgnoredDTO(i: IgnoredContact): IgnoredContactDTO {
  return {
    id: i.id,
    instanceId: i.instanceId,
    phone: i.phone,
    label: i.label,
    createdBy: i.createdBy,
    createdAt: i.createdAt.toISOString(),
  };
}

/** Digits-only phone number used for ignore-list matching. */
export function normalizePhone(input: string): string {
  return input.split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function previewFor(m: Pick<Message, 'type' | 'text' | 'transcript' | 'sender'>): string {
  const prefix = m.sender === 'AI' ? '🤖 ' : m.sender === 'AGENT' ? 'You: ' : '';
  if (m.type === 'AUDIO') return `${prefix}🎤 ${m.transcript ?? 'Voice note'}`.slice(0, 120);
  if (m.type === 'CALL') return `📞 ${m.text ?? 'Call'}`.slice(0, 120);
  if (m.type === 'IMAGE') return `${prefix}📷 ${m.text ?? 'Photo'}`.slice(0, 120);
  return `${prefix}${m.text ?? ''}`.slice(0, 120);
}
