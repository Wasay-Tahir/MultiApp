import { config } from '../config.js';
import { createLogger } from '../logger.js';
import type { AiChatRequest, AiChatResponse } from '../../shared/types.js';
import { mockAiBot } from './mockBot.js';

const log = createLogger('ai-bot');

/**
 * Forward a processed customer message to the existing AI chat bot: POST {AI_BOT_URL}/ai/chat.
 * Falls back to the built-in mock bot when AI_BOT_URL is not configured.
 */
export async function askAiBot(payload: AiChatRequest): Promise<AiChatResponse> {
  if (!config.AI_BOT_URL) return mockAiBot(payload);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), config.AI_BOT_TIMEOUT_MS);
  try {
    const res = await fetch(`${config.AI_BOT_URL}/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.AI_BOT_API_KEY ? { Authorization: `Bearer ${config.AI_BOT_API_KEY}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`AI bot responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as Partial<AiChatResponse> & { message?: string; response?: string };
    // Be lenient about the reply field name.
    const reply = data.reply ?? data.message ?? data.response ?? '';
    return { reply, order: data.order ?? null, handoff: Boolean(data.handoff) };
  } catch (err) {
    log.error(`AI bot call failed for session ${payload.sessionId}`, err);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
