import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config, webhookUrl } from './config.js';
import { prisma } from './db.js';
import { createLogger } from './logger.js';
import { initRealtime } from './realtime.js';
import { purgeExpiredSessions, requireAuth } from './auth.js';
import { authRouter } from './routes/auth.js';
import { apiRouter } from './routes/api.js';
import { webhookRouter } from './webhook/router.js';
import { evolution } from './services/evolution.js';
import { emitInstance, expireStaleCalls, reconcileLidChats } from './pipeline.js';

const log = createLogger('server');
const app = express();
const server = http.createServer(app);
initRealtime(server);

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'data:', 'blob:'],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(cors({ origin: config.corsOrigins, credentials: true }));
// Voice notes arrive base64-encoded inside webhook payloads — allow large bodies.
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, demoMode: config.demoMode, uptime: process.uptime() });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// Evolution API → MultiBite (secret-protected, not dashboard-token protected)
app.use('/api/webhook', webhookRouter);
// Login / logout / current user
app.use('/api/auth', authRouter);
// Dashboard REST API (session required)
app.use('/api', requireAuth, apiRouter);
// Stored voice notes (fetched by the STT service and the dashboard audio player)
fs.mkdirSync(config.mediaDir, { recursive: true });
app.use('/media', express.static(config.mediaDir, { maxAge: '7d', fallthrough: false }));

// Serve the built React dashboard in production
const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client');
if (fs.existsSync(path.join(clientDir, 'index.html'))) {
  app.use(express.static(clientDir, { maxAge: '1h', index: false }));
  app.get(/^\/(?!api|socket\.io|media).*/, (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
}

// ─── Connection-state reconciler ────────────────────────────────────────
// Webhooks can be missed (restarts, network); periodically sync statuses from Evolution.
async function syncInstanceStates() {
  if (!evolution.enabled) return;
  try {
    const remote = await evolution.fetchInstances();
    const local = await prisma.instance.findMany({ where: { isDemo: false } });
    for (const inst of local) {
      const r = remote.find((x) => x.instanceName === inst.instanceName);
      const status = r?.status ?? 'close';
      const phone = r?.ownerJid ? r.ownerJid.split('@')[0] : inst.phoneNumber;
      if (status !== inst.status || phone !== inst.phoneNumber || (r?.profilePicUrl ?? inst.profilePic) !== inst.profilePic) {
        await prisma.instance.update({
          where: { id: inst.id },
          data: { status, phoneNumber: phone, profilePic: r?.profilePicUrl ?? inst.profilePic },
        });
        await emitInstance(inst.id);
      }
    }
  } catch (err) {
    log.warn('instance state sync failed', err);
  }
}

server.listen(config.PORT, () => {
  log.info(`MultiBite listening on http://localhost:${config.PORT}`);
  log.info(`Webhook URL for Evolution API: ${webhookUrl()}`);
  if (config.demoMode) log.warn('DEMO MODE — EVO_API_URL not set; outbound WhatsApp messages are recorded locally only.');
  if (!config.AI_BOT_URL) log.warn('AI_BOT_URL not set — using built-in mock ordering bot.');
  if (!config.STT_SERVICE_URL) log.warn('STT_SERVICE_URL not set — voice notes get stub transcripts.');
  void syncInstanceStates();
  void reconcileLidChats().catch((err) => log.warn('lid reconcile failed', err));
});
const syncTimer = setInterval(syncInstanceStates, 30_000);
const callTimer = setInterval(() => void expireStaleCalls().catch(() => undefined), 30_000);
const sessionTimer = setInterval(() => void purgeExpiredSessions().catch(() => undefined), 3600_000);

async function shutdown(signal: string) {
  log.info(`${signal} received, shutting down`);
  clearInterval(syncTimer);
  clearInterval(sessionTimer);
  clearInterval(callTimer);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
