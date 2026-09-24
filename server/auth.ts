import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { User } from '@prisma/client';
import { config } from './config.js';
import { prisma } from './db.js';
import type { AuthUserDTO, UserRole } from '../shared/types.js';

// ─── Types ───────────────────────────────────────────────────────────────

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUserDTO;
      sessionId?: string;
    }
  }
}

export const SESSION_COOKIE = 'mb_session';

export function toAuthUser(u: Pick<User, 'id' | 'email' | 'name' | 'role'>): AuthUserDTO {
  return { id: u.id, email: u.email, name: u.name, role: u.role as UserRole };
}

// ─── Password hashing (scrypt, no native deps) ───────────────────────────

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keylen, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, saltB64, keyB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Used to equalise timing when the email doesn't exist. */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string) {
  dummyHash ??= hashPassword('not-a-real-password');
  await verifyPassword(password, await dummyHash);
}

// ─── Sessions ────────────────────────────────────────────────────────────

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function createSession(userId: string, meta: { ip?: string; userAgent?: string }) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_HOURS * 3600_000);
  const session = await prisma.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt, ip: meta.ip?.slice(0, 64), userAgent: meta.userAgent?.slice(0, 255) },
  });
  return { token, session };
}

/** Resolves a raw session token to its (active) user, sliding `lastUsedAt`. */
export async function getSessionUser(token: string | undefined | null) {
  if (!token) return null;
  const session = await prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!session) return null;
  if (session.expiresAt < new Date() || session.user.disabled) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  // Throttle writes: only bump lastUsedAt once a minute.
  if (Date.now() - session.lastUsedAt.getTime() > 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return { sessionId: session.id, user: toAuthUser(session.user) };
}

export async function destroySession(token: string | undefined | null) {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
}

export async function purgeExpiredSessions() {
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}

// ─── Cookies ─────────────────────────────────────────────────────────────

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[k] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
    maxAge: config.SESSION_TTL_HOURS * 3600_000,
  });
}

export function clearSessionCookie(req: Request, res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
}

// ─── Middleware ──────────────────────────────────────────────────────────

const SERVICE_USER: AuthUserDTO = { id: 'service', email: 'service@multibite', name: 'API', role: 'ADMIN' };

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Requires a logged-in dashboard session (httpOnly cookie).
 * For scripts/integrations, `Authorization: Bearer ${DASHBOARD_TOKEN}` is accepted as a service account when configured.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') ?? '';
    if (config.DASHBOARD_TOKEN && header.startsWith('Bearer ') && safeEqual(header.slice(7), config.DASHBOARD_TOKEN)) {
      req.user = SERVICE_USER;
      return next();
    }
    const found = await getSessionUser(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    if (!found) return void res.status(401).json({ error: 'Not signed in' });
    req.user = found.user;
    req.sessionId = found.sessionId;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(role: UserRole) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.user?.role === role || req.user?.role === 'ADMIN') return next();
    res.status(403).json({ error: 'You do not have permission to do that' });
  };
}

/** Verifies the ?secret= query param Evolution API appends to webhook calls. */
export function verifyWebhookSecret(req: Request): boolean {
  if (!config.WEBHOOK_SECRET) return true;
  const provided = (req.query.secret as string | undefined) ?? req.header('x-webhook-secret') ?? '';
  return safeEqual(provided, config.WEBHOOK_SECRET);
}

// ─── Login rate limiting (in-memory, per IP and per email) ───────────────

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 8;
const failures = new Map<string, { count: number; first: number }>();

export function loginBlockedFor(keys: string[]): number {
  const now = Date.now();
  let wait = 0;
  for (const k of keys) {
    const f = failures.get(k);
    if (!f) continue;
    if (now - f.first > WINDOW_MS) failures.delete(k);
    else if (f.count >= MAX_FAILURES) wait = Math.max(wait, f.first + WINDOW_MS - now);
  }
  return wait;
}

export function recordLoginFailure(keys: string[]) {
  const now = Date.now();
  for (const k of keys) {
    const f = failures.get(k);
    if (!f || now - f.first > WINDOW_MS) failures.set(k, { count: 1, first: now });
    else f.count++;
  }
}

export function clearLoginFailures(keys: string[]) {
  keys.forEach((k) => failures.delete(k));
}
