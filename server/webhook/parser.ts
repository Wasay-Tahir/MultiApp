import type { ConnectionStatus } from '../../shared/types.js';

/**
 * Normalizes raw Evolution API v2 webhook payloads into strongly-typed events.
 *
 * Evolution sends `event` as "messages.upsert" (global webhook) while docs / env
 * config use "MESSAGES_UPSERT"; with `byEvents: true` the event is in the URL
 * path ("messages-upsert"). All three spellings are accepted.
 */

export interface InboundAudio {
  base64: string | null;
  url: string | null;
  mimetype: string;
  seconds: number | null;
  ptt: boolean;
}

export interface InboundMessage {
  externalId: string;
  remoteJid: string;
  /** remoteJid exactly as Evolution stored it (may be an @lid address). */
  rawRemoteJid: string;
  fromMe: boolean;
  pushName: string | null;
  timestamp: Date;
  type: 'TEXT' | 'AUDIO' | 'IMAGE' | 'UNSUPPORTED';
  text: string | null;
  audio: InboundAudio | null;
  /** Demo/simulator only — handed to the STT stub. */
  devTranscriptHint?: string;
}

/** Baileys call event as forwarded by Evolution's CALL webhook. */
export interface InboundCall {
  id: string;
  from: string;
  status: 'offer' | 'ringing' | 'accept' | 'reject' | 'timeout' | 'terminate';
  isVideo: boolean;
  isGroup: boolean;
  date: Date;
}

export type ParsedEvent =
  | { kind: 'message'; instanceName: string; message: InboundMessage }
  | { kind: 'connection'; instanceName: string; state: ConnectionStatus; ownerJid: string | null; statusReason: number | null }
  | { kind: 'call'; instanceName: string; call: InboundCall }
  | { kind: 'qrcode'; instanceName: string; base64: string | null; code: string | null; pairingCode: string | null }
  | { kind: 'ignored'; instanceName: string | null; reason: string };

export function normalizeEventName(name: unknown): string {
  return String(name ?? '').trim().toUpperCase().replace(/[.\-\s]/g, '_');
}

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function toState(v: unknown): ConnectionStatus {
  const s = String(v ?? '').toLowerCase();
  return s === 'open' ? 'open' : s === 'connecting' ? 'connecting' : 'close';
}

function resolveJid(key: Obj): string {
  const jid: string = key.remoteJid ?? '';
  // Newer WhatsApp "LID" addressing: prefer the phone-number JID when Evolution provides it.
  if (jid.endsWith('@lid')) return key.remoteJidAlt ?? key.senderPn ?? jid;
  return jid;
}

function parseMessage(data: Obj): InboundMessage | { ignored: string } {
  const key: Obj = data.key ?? {};
  const remoteJid = resolveJid(key);
  if (!remoteJid || !key.id) return { ignored: 'missing key' };
  if (remoteJid.endsWith('@g.us')) return { ignored: 'group message' };
  if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@broadcast') || remoteJid.endsWith('@newsletter')) {
    return { ignored: 'broadcast/status' };
  }

  const msg: Obj = data.message ?? {};
  const ts = Number(data.messageTimestamp);
  const base: Omit<InboundMessage, 'type' | 'text' | 'audio'> = {
    externalId: String(key.id),
    remoteJid,
    rawRemoteJid: key.remoteJid ?? remoteJid,
    fromMe: Boolean(key.fromMe),
    pushName: data.pushName ?? null,
    timestamp: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
  };

  // Protocol / reaction / receipt noise
  if (msg.protocolMessage || msg.reactionMessage || msg.senderKeyDistributionMessage && Object.keys(msg).length === 1) {
    return { ignored: 'protocol message' };
  }

  const text: string | undefined =
    msg.conversation ?? msg.extendedTextMessage?.text ?? msg.ephemeralMessage?.message?.extendedTextMessage?.text;
  if (text) return { ...base, type: 'TEXT', text, audio: null };

  const audio: Obj | undefined = msg.audioMessage ?? msg.pttMessage;
  if (audio || data.messageType === 'audioMessage') {
    const a = audio ?? {};
    return {
      ...base,
      type: 'AUDIO',
      text: null,
      audio: {
        base64: msg.base64 ?? data.base64 ?? null,
        url: a.url ?? data.mediaUrl ?? null,
        mimetype: a.mimetype ?? 'audio/ogg; codecs=opus',
        seconds: a.seconds != null ? Number(a.seconds) : null,
        ptt: Boolean(a.ptt ?? true),
      },
    };
  }

  if (msg.imageMessage) return { ...base, type: 'IMAGE', text: msg.imageMessage.caption ?? null, audio: null };
  if (msg.buttonsResponseMessage?.selectedDisplayText) {
    return { ...base, type: 'TEXT', text: msg.buttonsResponseMessage.selectedDisplayText, audio: null };
  }
  if (msg.listResponseMessage?.title) return { ...base, type: 'TEXT', text: msg.listResponseMessage.title, audio: null };

  return { ...base, type: 'UNSUPPORTED', text: `[${data.messageType ?? 'unsupported message'}]`, audio: null };
}

export function parseEvolutionWebhook(body: unknown, pathEvent?: string): ParsedEvent[] {
  if (!body || typeof body !== 'object') return [{ kind: 'ignored', instanceName: null, reason: 'empty body' }];
  const b = body as Obj;
  const event = normalizeEventName(b.event ?? pathEvent);
  const instanceName: string | null =
    (typeof b.instance === 'string' ? b.instance : b.instance?.instanceName) ?? b.instanceName ?? null;
  if (!instanceName) return [{ kind: 'ignored', instanceName: null, reason: 'missing instance' }];

  switch (event) {
    case 'MESSAGES_UPSERT': {
      const raw: Obj[] = Array.isArray(b.data) ? b.data : Array.isArray(b.data?.messages) ? b.data.messages : [b.data ?? {}];
      return raw.map((d): ParsedEvent => {
        const parsed = parseMessage(d);
        return 'ignored' in parsed
          ? { kind: 'ignored', instanceName, reason: parsed.ignored }
          : { kind: 'message', instanceName, message: parsed };
      });
    }
    case 'CONNECTION_UPDATE': {
      const d: Obj = b.data ?? {};
      const reason = Number(d.statusReason ?? d.lastDisconnect?.error?.output?.statusCode);
      return [
        {
          kind: 'connection',
          instanceName,
          state: toState(d.state ?? d.connection),
          ownerJid: d.wuid ?? b.sender ?? null,
          statusReason: Number.isFinite(reason) && reason > 0 ? reason : null,
        },
      ];
    }
    case 'CALL': {
      const c: Obj = Array.isArray(b.data) ? b.data[0] ?? {} : b.data ?? {};
      if (!c.id || !c.from) return [{ kind: 'ignored', instanceName, reason: 'call without id/from' }];
      const ts = c.date ? new Date(c.date) : new Date();
      return [
        {
          kind: 'call',
          instanceName,
          call: {
            id: String(c.id),
            from: String(c.from),
            status: String(c.status ?? 'offer') as InboundCall['status'],
            isVideo: Boolean(c.isVideo),
            isGroup: Boolean(c.isGroup),
            date: Number.isNaN(ts.getTime()) ? new Date() : ts,
          },
        },
      ];
    }
    case 'QRCODE_UPDATED': {
      const q: Obj = b.data?.qrcode ?? b.data ?? {};
      return [{ kind: 'qrcode', instanceName, base64: q.base64 ?? null, code: q.code ?? null, pairingCode: q.pairingCode ?? null }];
    }
    default:
      return [{ kind: 'ignored', instanceName, reason: `unhandled event ${event || '(none)'}` }];
  }
}
