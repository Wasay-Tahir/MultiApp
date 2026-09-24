import { randomUUID } from 'node:crypto';
import { config, webhookUrl } from '../config.js';
import { createLogger } from '../logger.js';
import type { ConnectionStatus } from '../../shared/types.js';

const log = createLogger('evolution');

export class EvolutionError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
  }
}

export const WEBHOOK_EVENTS = ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED', 'CALL'] as const;

interface RequestOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  apikey?: string;
  body?: unknown;
  timeoutMs?: number;
}

async function evoRequest<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  if (!config.EVO_API_URL) throw new EvolutionError('Evolution API is not configured (demo mode)', 503);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
  try {
    const res = await fetch(`${config.EVO_API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        apikey: opts.apikey ?? config.EVO_GLOBAL_KEY ?? '',
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON response */
    }
    if (!res.ok) {
      const msg =
        (data as { response?: { message?: unknown } })?.response?.message ??
        (data as { message?: unknown })?.message ??
        res.statusText;
      throw new EvolutionError(`Evolution ${opts.method ?? 'GET'} ${path} failed: ${JSON.stringify(msg)}`, res.status, data);
    }
    return data as T;
  } catch (err) {
    if (err instanceof EvolutionError) throw err;
    throw new EvolutionError(`Evolution request ${path} failed: ${(err as Error).message}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

export interface QrResult {
  base64: string | null;
  code: string | null;
  pairingCode: string | null;
}

export interface CreatedInstance {
  token: string;
  qr: QrResult | null;
}

function normalizeState(state: unknown): ConnectionStatus {
  const s = String(state ?? '').toLowerCase();
  if (s === 'open' || s === 'connected') return 'open';
  if (s === 'connecting') return 'connecting';
  return 'close';
}

function normalizeQr(data: unknown): QrResult | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const nested = (d.qrcode ?? d) as Record<string, unknown>;
  const base64 = (nested.base64 as string | undefined) ?? null;
  const code = (nested.code as string | undefined) ?? null;
  const pairingCode = (nested.pairingCode as string | undefined) ?? null;
  if (!base64 && !code && !pairingCode) return null;
  return { base64, code, pairingCode };
}

/**
 * Thin, typed wrapper around the Evolution API v2 REST surface.
 * In demo mode every call resolves locally so the dashboard stays usable.
 */
export const evolution = {
  get enabled() {
    return !config.demoMode;
  },

  async createInstance(instanceName: string): Promise<CreatedInstance> {
    if (config.demoMode) return { token: `demo-${randomUUID()}`, qr: null };
    const data = await evoRequest<Record<string, unknown>>('/instance/create', {
      method: 'POST',
      body: {
        instanceName,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
        groupsIgnore: true,
        webhook: {
          url: webhookUrl(),
          byEvents: false,
          base64: true,
          events: WEBHOOK_EVENTS,
        },
      },
    });
    // v2 returns `hash` as a string; some builds return { apikey }.
    const hash = data.hash as string | { apikey?: string } | undefined;
    const token = typeof hash === 'string' ? hash : hash?.apikey;
    if (!token) throw new EvolutionError('Evolution did not return an instance token', 502, data);
    return { token, qr: normalizeQr(data.qrcode) };
  },

  /** (Re)configure the webhook for an existing instance. */
  async setWebhook(instanceName: string): Promise<void> {
    if (config.demoMode) return;
    await evoRequest(`/webhook/set/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: {
        webhook: {
          enabled: true,
          url: webhookUrl(),
          byEvents: false,
          base64: true,
          events: WEBHOOK_EVENTS,
        },
      },
    });
  },

  async connect(instanceName: string): Promise<QrResult | null> {
    if (config.demoMode) return null;
    const data = await evoRequest<unknown>(`/instance/connect/${encodeURIComponent(instanceName)}`);
    return normalizeQr(data);
  },

  async connectionState(instanceName: string): Promise<ConnectionStatus> {
    if (config.demoMode) return 'open';
    const data = await evoRequest<{ instance?: { state?: string }; state?: string }>(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
    );
    return normalizeState(data.instance?.state ?? data.state);
  },

  async fetchInstances(): Promise<
    { instanceName: string; status: ConnectionStatus; ownerJid: string | null; profilePicUrl: string | null }[]
  > {
    if (config.demoMode) return [];
    const data = await evoRequest<unknown[]>('/instance/fetchInstances');
    return (Array.isArray(data) ? data : []).map((raw) => {
      // v2 shape: { name, connectionStatus, ownerJid, profilePicUrl } ; v1 shape: { instance: {...} }
      const r = (raw as Record<string, unknown>) ?? {};
      const inner = (r.instance as Record<string, unknown>) ?? r;
      return {
        instanceName: String(inner.name ?? inner.instanceName ?? ''),
        status: normalizeState(inner.connectionStatus ?? inner.status ?? inner.state),
        ownerJid: (inner.ownerJid as string | undefined) ?? (inner.owner as string | undefined) ?? null,
        profilePicUrl: (inner.profilePicUrl as string | undefined) ?? null,
      };
    });
  },

  /** POST /message/sendText/{instanceName} with the per-instance apikey. Returns WhatsApp message id. */
  async sendText(instanceName: string, instanceToken: string, number: string, text: string): Promise<string | null> {
    if (config.demoMode) {
      log.info(`[demo] sendText ${instanceName} → ${number}: ${text.slice(0, 80)}`);
      return `DEMO-${randomUUID()}`;
    }
    const data = await evoRequest<{ key?: { id?: string } }>(`/message/sendText/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      apikey: instanceToken,
      body: { number, text, delay: 800, linkPreview: false },
    });
    return data?.key?.id ?? null;
  },

  async sendPresence(instanceName: string, instanceToken: string, number: string, presence: 'composing' | 'paused') {
    if (config.demoMode) return;
    await evoRequest(`/chat/sendPresence/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      apikey: instanceToken,
      body: { number, presence, delay: 1200 },
      timeoutMs: 5000,
    }).catch((e) => log.debug('sendPresence failed', e));
  },

  /** Download decrypted media (voice notes) as base64. */
  async getBase64FromMediaMessage(
    instanceName: string,
    instanceToken: string,
    messageId: string,
  ): Promise<{ base64: string; mimetype: string | null } | null> {
    if (config.demoMode) return null;
    const data = await evoRequest<{ base64?: string; mimetype?: string }>(
      `/chat/getBase64FromMediaMessage/${encodeURIComponent(instanceName)}`,
      { method: 'POST', apikey: instanceToken, body: { message: { key: { id: messageId } }, convertToMp4: false }, timeoutMs: 45_000 },
    );
    return data?.base64 ? { base64: data.base64, mimetype: data.mimetype ?? null } : null;
  },

  /**
   * True if Evolution has any message in this chat older than `beforeTs` (unix seconds) — i.e. the contact
   * already had a WhatsApp conversation with this number (from the history synced at pairing, or earlier traffic).
   * Requires DATABASE_SAVE_DATA_HISTORIC=true on the Evolution server.
   */
  async hasEarlierMessages(instanceName: string, instanceToken: string, remoteJid: string, beforeTs: number, excludeId?: string): Promise<boolean> {
    if (config.demoMode) return false;
    const data = await evoRequest<{ messages?: { records?: { key?: { id?: string }; messageTimestamp?: number | string }[] } }>(
      `/chat/findMessages/${encodeURIComponent(instanceName)}`,
      { method: 'POST', apikey: instanceToken, body: { where: { key: { remoteJid } }, page: 1, offset: 25 }, timeoutMs: 8000 },
    );
    const records = data?.messages?.records ?? [];
    return records.some((r) => r.key?.id !== excludeId && Number(r.messageTimestamp) > 0 && Number(r.messageTimestamp) < beforeTs - 1);
  },

  /**
   * Applies MultiBite's instance settings (POST /settings/set/{instance}):
   * - calls are not auto-rejected and get no automatic reply, so they ring through to the phone
   * - group chats ignored; statuses not marked read
   * - wavoipToken is always cleared (no third-party call bridge)
   */
  async applySafeSettings(instanceName: string): Promise<void> {
    if (config.demoMode) return;
    await evoRequest(`/settings/set/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: {
        rejectCall: false,
        msgCall: '',
        groupsIgnore: true,
        alwaysOnline: false,
        readMessages: true,
        readStatus: false,
        syncFullHistory: false,
        wavoipToken: '',
      },
    });
  },

  /** Contacts as Evolution knows them (POST /chat/findContacts). */
  async findContacts(
    instanceName: string,
    instanceToken: string,
    where: { remoteJid?: string; pushName?: string },
  ): Promise<{ remoteJid: string; pushName: string | null; profilePicUrl: string | null }[]> {
    if (config.demoMode) return [];
    const data = await evoRequest<{ remoteJid: string; pushName?: string | null; profilePicUrl?: string | null }[]>(
      `/chat/findContacts/${encodeURIComponent(instanceName)}`,
      { method: 'POST', apikey: instanceToken, body: { where }, timeoutMs: 8000 },
    );
    return (Array.isArray(data) ? data : []).map((c) => ({ remoteJid: c.remoteJid, pushName: c.pushName ?? null, profilePicUrl: c.profilePicUrl ?? null }));
  },

  async logout(instanceName: string): Promise<void> {
    if (config.demoMode) return;
    await evoRequest(`/instance/logout/${encodeURIComponent(instanceName)}`, { method: 'DELETE' });
  },

  async deleteInstance(instanceName: string): Promise<void> {
    if (config.demoMode) return;
    await evoRequest(`/instance/delete/${encodeURIComponent(instanceName)}`, { method: 'DELETE' });
  },
};
