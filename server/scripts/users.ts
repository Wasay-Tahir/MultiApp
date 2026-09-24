/**
 * Dashboard user management.
 *
 *   npm run users -- list
 *   npm run users -- create --email jane@resto.com --name "Jane" [--role ADMIN|AGENT] [--password ...]
 *   npm run users -- reset-password --email jane@resto.com [--password ...]
 *   npm run users -- disable --email jane@resto.com      (also signs them out everywhere)
 *   npm run users -- enable  --email jane@resto.com
 *
 * If --password is omitted a strong random one is generated and printed once.
 */
import { randomBytes } from 'node:crypto';
import { prisma } from '../db.js';
import { hashPassword } from '../auth.js';

const [cmd, ...rest] = process.argv.slice(2);
const args: Record<string, string> = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) args[rest[i].slice(2)] = rest[i + 1]?.startsWith('--') || rest[i + 1] === undefined ? 'true' : rest[++i];
}

const generatePassword = () => randomBytes(12).toString('base64url');

function need(key: string): string {
  const v = args[key];
  if (!v || v === 'true') {
    console.error(`Missing --${key}`);
    process.exit(1);
  }
  return v;
}

function checkPassword(pw: string) {
  if (pw.length < 10) {
    console.error('Password must be at least 10 characters.');
    process.exit(1);
  }
}

async function main() {
  switch (cmd) {
    case 'list': {
      const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
      console.table(
        users.map((u) => ({ email: u.email, name: u.name, role: u.role, disabled: u.disabled, lastLogin: u.lastLoginAt?.toISOString() ?? '—' })),
      );
      break;
    }
    case 'create': {
      const email = need('email').toLowerCase();
      const name = need('name');
      const role = (args.role ?? 'AGENT').toUpperCase();
      if (role !== 'ADMIN' && role !== 'AGENT') throw new Error('--role must be ADMIN or AGENT');
      const password = args.password ?? generatePassword();
      checkPassword(password);
      await prisma.user.create({ data: { email, name, role, passwordHash: await hashPassword(password) } });
      console.log(`✔ Created ${role} ${email}${args.password ? '' : `\n  Password: ${password}`}`);
      break;
    }
    case 'reset-password': {
      const email = need('email').toLowerCase();
      const password = args.password ?? generatePassword();
      checkPassword(password);
      const user = await prisma.user.update({ where: { email }, data: { passwordHash: await hashPassword(password) } });
      await prisma.session.deleteMany({ where: { userId: user.id } });
      console.log(`✔ Password reset for ${email} (all sessions signed out)${args.password ? '' : `\n  Password: ${password}`}`);
      break;
    }
    case 'disable':
    case 'enable': {
      const email = need('email').toLowerCase();
      const user = await prisma.user.update({ where: { email }, data: { disabled: cmd === 'disable' } });
      if (cmd === 'disable') await prisma.session.deleteMany({ where: { userId: user.id } });
      console.log(`✔ ${email} ${cmd}d`);
      break;
    }
    default:
      console.log('Usage: npm run users -- <list|create|reset-password|disable|enable> [--email] [--name] [--role] [--password]');
      process.exit(cmd ? 1 : 0);
  }
}

main()
  .catch((e) => {
    console.error('✖', e.code === 'P2002' ? 'A user with that email already exists.' : e.code === 'P2025' ? 'No user with that email.' : e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
