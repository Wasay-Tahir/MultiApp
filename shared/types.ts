/**
 * MultiBite shared data models.
 * Imported by both the Express/Socket.io server and the React dashboard.
 */

// ─── Enums ────────────────────────────────────────────────────────────────

export type ConnectionStatus = 'open' | 'connecting' | 'close';
export type MessageDirection = 'INBOUND' | 'OUTBOUND';
export type MessageSender = 'CUSTOMER' | 'AI' | 'AGENT' | 'SYSTEM';
export type MessageType = 'TEXT' | 'AUDIO' | 'IMAGE' | 'ORDER' | 'SYSTEM' | 'CALL' | 'UNSUPPORTED';
export type CallStatus = 'RINGING' | 'ANSWERED' | 'ENDED' | 'MISSED' | 'DECLINED';
export type MessageStatus = 'PENDING' | 'SENT' | 'RECEIVED' | 'FAILED';
export type TranscriptStatus = 'PENDING' | 'DONE' | 'FAILED';

export const ORDER_STATUSES = [
  'DRAFT',
  'PENDING_CONFIRMATION',
  'SENT_TO_KITCHEN',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type ChatFilter = 'all' | 'ai' | 'human';

/** Who the AI bot answers on a WhatsApp account. */
export const AI_MODES = ['ALL', 'NEW_CONTACTS', 'OFF'] as const;
export type AiMode = (typeof AI_MODES)[number];
export type ContactType = 'NEW' | 'EXISTING';

// ─── Instances (restaurant WhatsApp numbers) ─────────────────────────────

export interface InstanceDTO {
  id: string;
  instanceName: string;
  displayName: string;
  phoneNumber: string | null;
  profilePic: string | null;
  status: ConnectionStatus;
  /** Simulated account: no Evolution instance, messages are recorded locally. */
  isDemo: boolean;
  aiMode: AiMode;
  autoTakeoverOnPhoneReply: boolean;
  /** Anti-ban daily cap on outbound messages, and how many were sent today. */
  dailySendLimit: number;
  sentToday: number;
  lastDisconnect: { code: number | null; reason: string | null; at: string } | null;
  unreadCount: number;
  humanChats: number;
  createdAt: string;
}

export interface QrCodePayload {
  instanceId: string;
  instanceName: string;
  base64: string | null;
  pairingCode: string | null;
  code: string | null;
}

// ─── Chats & messages ────────────────────────────────────────────────────

export interface ChatDTO {
  id: string;
  instanceId: string;
  remoteJid: string;
  phone: string;
  customerName: string | null;
  isAiActive: boolean;
  contactType: ContactType | null;
  takeoverBy: string | null;
  takeoverAt: string | null;
  unreadCount: number;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  activeOrderStatus: OrderStatus | null;
}

export interface MessageDTO {
  id: string;
  chatId: string;
  instanceId: string;
  externalId: string | null;
  direction: MessageDirection;
  sender: MessageSender;
  type: MessageType;
  text: string | null;
  transcript: string | null;
  transcriptStatus: TranscriptStatus | null;
  mediaUrl: string | null;
  mediaMime: string | null;
  mediaSeconds: number | null;
  status: MessageStatus;
  error: string | null;
  agentName: string | null;
  orderId: string | null;
  callStatus: CallStatus | null;
  callDurationSec: number | null;
  createdAt: string;
}

/** Result of the STT pipeline for one voice note. */
export interface Transcript {
  text: string;
  language?: string;
  confidence?: number;
}

// ─── Orders ──────────────────────────────────────────────────────────────

export interface OrderItem {
  name: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
}

export interface OrderDTO {
  id: string;
  chatId: string;
  instanceId: string;
  items: OrderItem[];
  deliveryAddress: string | null;
  notes: string | null;
  currency: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: OrderStatus;
  raw: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface IgnoredContactDTO {
  id: string;
  /** null = ignored on all accounts */
  instanceId: string | null;
  phone: string;
  label: string | null;
  createdBy: string | null;
  createdAt: string;
}

// ─── Existing AI chat bot contract (POST {AI_BOT_URL}/ai/chat) ───────────

export interface AiChatRequest {
  sessionId: string;
  instanceName: string;
  restaurantName: string;
  customer: { jid: string; phone: string; name: string | null };
  message: { type: 'TEXT' | 'AUDIO'; text: string; isTranscribed: boolean };
  history: { role: 'user' | 'assistant'; content: string }[];
  currentOrder: Omit<OrderDTO, 'raw'> | null;
}

export interface AiOrderPayload {
  items: OrderItem[];
  deliveryAddress?: string | null;
  notes?: string | null;
  currency?: string;
  deliveryFee?: number;
  total?: number;
  status?: OrderStatus;
}

export interface AiChatResponse {
  /** One or more text replies to send back to the customer. */
  reply: string | string[];
  /** Structured order extracted so far (optional). */
  order?: AiOrderPayload | null;
  /** Ask a human to take over this conversation. */
  handoff?: boolean;
}

// ─── Socket.io event maps ────────────────────────────────────────────────

export interface HumanAlert {
  chat: ChatDTO;
  message: MessageDTO;
  instanceName: string;
  reason: 'TAKEOVER_MESSAGE' | 'BOT_HANDOFF' | 'BOT_ERROR' | 'MISSED_CALL';
}

export interface ServerToClientEvents {
  'instance:update': (instance: InstanceDTO) => void;
  'instance:removed': (payload: { id: string }) => void;
  'instance:qr': (payload: QrCodePayload) => void;
  'chat:upsert': (chat: ChatDTO) => void;
  'chat:removed': (payload: { id: string; instanceId: string }) => void;
  'chat:message': (message: MessageDTO) => void;
  'message:update': (message: MessageDTO) => void;
  'order:update': (order: OrderDTO) => void;
  'ai:typing': (payload: { chatId: string; typing: boolean }) => void;
  'alert:human': (alert: HumanAlert) => void;
  /** A WhatsApp call is ringing on one of the accounts. */
  'call:incoming': (payload: IncomingCallAlert) => void;
  /** WhatsApp disconnected an account in a way that needs attention (logged out, restricted, replaced). */
  'instance:alert': (payload: InstanceAlert) => void;
}

export interface IncomingCallAlert {
  callId: string;
  instanceId: string;
  instanceName: string;
  chatId: string;
  callerName: string | null;
  phone: string;
  isVideo: boolean;
}

export interface InstanceAlert {
  instanceId: string;
  displayName: string;
  code: number | null;
  severity: 'warning' | 'critical';
  title: string;
  detail: string;
}


export interface ClientToServerEvents {
  'chat:focus': (payload: { chatId: string | null }) => void;
}

// ─── REST helpers ────────────────────────────────────────────────────────

export type UserRole = 'ADMIN' | 'AGENT';

export interface AuthUserDTO {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface MetaDTO {
  demoMode: boolean;
  maxInstances: number;
  evolutionConfigured: boolean;
  sttConfigured: boolean;
  aiBotConfigured: boolean;
  /** Master switch: when false, the AI bot is disabled everywhere and the dashboard should not offer AI controls. */
  aiEnabled: boolean;
  version: string;
}

export interface SimulateRequest {
  instanceId: string;
  phone: string;
  name?: string;
  kind: 'text' | 'audio';
  text: string;
  /** Simulate staff replying from the restaurant's phone instead of the customer writing. */
  fromMe?: boolean;
}
