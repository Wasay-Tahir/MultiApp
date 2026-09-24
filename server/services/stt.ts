import { config } from '../config.js';
import { createLogger } from '../logger.js';
import type { Transcript } from '../../shared/types.js';

const log = createLogger('stt');

export interface TranscribeOptions {
  mimetype?: string | null;
  /** Demo-only: text the stub returns so simulated voice notes produce a realistic transcript. */
  devHint?: string;
}

/**
 * Bridge to the existing external speech-to-text pipeline.
 *
 * Contract: POST {STT_SERVICE_URL}  { mediaUrl, mimetype }  →  { text, language?, confidence? }
 * The mediaUrl is served by MultiBite at ${PUBLIC_URL}/media/<file>.ogg and must be reachable by the STT service.
 * Without STT_SERVICE_URL a stub transcript is returned so the rest of the pipeline can be exercised.
 */
export async function transcribeAudio(mediaUrl: string, opts: TranscribeOptions = {}): Promise<Transcript> {
  if (!config.STT_SERVICE_URL) {
    await new Promise((r) => setTimeout(r, 700)); // mimic latency
    return { text: opts.devHint?.trim() || '(stub transcript — configure STT_SERVICE_URL)', language: 'en', confidence: 1 };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetch(config.STT_SERVICE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.STT_API_KEY ? { Authorization: `Bearer ${config.STT_API_KEY}` } : {}),
      },
      body: JSON.stringify({ mediaUrl, mimetype: opts.mimetype ?? 'audio/ogg; codecs=opus' }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`STT service responded ${res.status}`);
    const data = (await res.json()) as Partial<Transcript> & { transcript?: string };
    const text = (data.text ?? data.transcript ?? '').trim();
    if (!text) throw new Error('STT service returned an empty transcript');
    return { text, language: data.language, confidence: data.confidence };
  } catch (err) {
    log.error(`transcription failed for ${mediaUrl}`, err);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
