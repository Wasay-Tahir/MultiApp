import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const optionalUrl = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v.replace(/\/+$/, '') : undefined))
  .pipe(z.string().url().optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),

  EVO_API_URL: optionalUrl,
  EVO_GLOBAL_KEY: z.string().optional(),
  WEBHOOK_SECRET: z.string().optional(),

  STT_SERVICE_URL: optionalUrl,
  STT_API_KEY: z.string().optional(),
  /** Master switch: when false, the AI bot never runs and every chat goes straight to a human. */
  AI_ENABLED: z.coerce.boolean().default(false),
  AI_BOT_URL: optionalUrl,
  AI_BOT_API_KEY: z.string().optional(),
  AI_BOT_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

  /** Optional service token for scripts: `Authorization: Bearer <token>` acts as an ADMIN API user. */
  DASHBOARD_TOKEN: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(24 * 7),
  MAX_INSTANCES: z.coerce.number().int().min(1).max(50).default(10),
  MEDIA_DIR: z.string().default('./storage/media'),
});

// API_PORT wins over PORT so tools that inject PORT for the Vite dev server don't collide with the API.
const parsed = EnvSchema.safeParse({ ...process.env, PORT: process.env.API_PORT ?? process.env.PORT });
if (!parsed.success) {
  console.error('❌ Invalid environment configuration:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const env = parsed.data;

export const config = {
  ...env,
  PUBLIC_URL: env.PUBLIC_URL.replace(/\/+$/, ''),
  isProd: env.NODE_ENV === 'production',
  /** Demo mode = no Evolution API configured; outbound sends are recorded locally only. */
  demoMode: !env.EVO_API_URL,
  aiEnabled: env.AI_ENABLED,
  mediaDir: path.resolve(env.MEDIA_DIR),
  corsOrigins: env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  version: '1.0.0',
};

export function webhookUrl(): string {
  const qs = config.WEBHOOK_SECRET ? `?secret=${encodeURIComponent(config.WEBHOOK_SECRET)}` : '';
  return `${config.PUBLIC_URL}/api/webhook${qs}`;
}
