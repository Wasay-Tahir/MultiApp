import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { createLogger } from '../logger.js';
import {
  burnPasswordCheck,
  clearLoginFailures,
  clearSessionCookie,
  createSession,
  destroySession,
  loginBlockedFor,
  parseCookies,
  recordLoginFailure,
  requireAuth,
  SESSION_COOKIE,
  setSessionCookie,
  toAuthUser,
  verifyPassword,
} from '../auth.js';

const log = createLogger('auth');
export const authRouter = Router();

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(256),
});

authRouter.post('/login', async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'Enter a valid email and password' });
  const { email, password } = parsed.data;
  const keys = [`ip:${req.ip}`, `email:${email}`];

  const wait = loginBlockedFor(keys);
  if (wait > 0) {
    res.setHeader('Retry-After', Math.ceil(wait / 1000));
    return void res.status(429).json({ error: `Too many failed attempts. Try again in ${Math.ceil(wait / 60_000)} min.` });
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = user && !user.disabled ? await verifyPassword(password, user.passwordHash) : (await burnPasswordCheck(password), false);
  if (!ok || !user) {
    recordLoginFailure(keys);
    log.warn(`failed login for ${email} from ${req.ip}`);
    return void res.status(401).json({ error: 'Incorrect email or password' });
  }

  clearLoginFailures(keys);
  const { token } = await createSession(user.id, { ip: req.ip, userAgent: req.header('user-agent') });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  setSessionCookie(req, res, token);
  log.info(`${email} signed in`);
  res.json({ user: toAuthUser(user) });
});

authRouter.post('/logout', async (req, res) => {
  await destroySession(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});
