import { Router } from 'express';
import { verifyWebhookSecret } from '../auth.js';
import { createLogger } from '../logger.js';
import { dispatchEvent } from '../pipeline.js';
import { parseEvolutionWebhook } from './parser.js';

const log = createLogger('webhook');

/**
 * Evolution API v2 webhook receiver.
 *   POST /api/webhook            (byEvents: false — event name in body)
 *   POST /api/webhook/:event     (byEvents: true  — e.g. /api/webhook/messages-upsert)
 *
 * Responds 200 immediately and processes asynchronously so Evolution never times out
 * while STT / AI calls are running.
 */
export const webhookRouter = Router();

webhookRouter.post(['/', '/:event'], (req, res) => {
  if (!verifyWebhookSecret(req)) {
    log.warn(`rejected webhook with bad secret from ${req.ip}`);
    res.status(401).json({ error: 'invalid webhook secret' });
    return;
  }
  const events = parseEvolutionWebhook(req.body, req.params.event as string | undefined);
  res.status(200).json({ received: true, events: events.length });
  log.debug(`received ${events.map((e) => e.kind).join(',')} for ${events[0]?.instanceName ?? '?'}`);

  for (const ev of events) {
    dispatchEvent(ev).catch((err) => log.error(`failed to process ${ev.kind} event`, err));
  }
});
