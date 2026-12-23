import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export type PermissionName = 'notifications' | 'media';

export interface Account {
  id: string;
  label: string;
  partition: string;
  createdAt: string;
  /** Remembered Allow/Block choices; a missing key means "not asked yet". */
  permissions?: Partial<Record<PermissionName, boolean>>;
}

const filePath = () => join(app.getPath('userData'), 'accounts.json');

function load(): Account[] {
  const p = filePath();
  if (!existsSync(p)) return [];
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return [];
  }
}

function save(accounts: Account[]) {
  // Write then rename, so a crash mid-write can't leave a truncated file
  // (which load() would read as "no accounts").
  const tmp = `${filePath()}.tmp`;
  writeFileSync(tmp, JSON.stringify(accounts, null, 2), 'utf8');
  renameSync(tmp, filePath());
}

export function listAccounts(): Account[] {
  return load();
}

export function addAccount(label: string): Account {
  const accounts = load();
  const account: Account = {
    id: randomUUID(),
    label: label.trim() || `Account ${accounts.length + 1}`,
    partition: `persist:wa-${randomUUID()}`,
    createdAt: new Date().toISOString(),
  };
  accounts.push(account);
  save(accounts);
  return account;
}

export function savePermission(id: string, permission: PermissionName, allowed: boolean): void {
  const accounts = load();
  const account = accounts.find((a) => a.id === id);
  if (!account) return;
  account.permissions = { ...account.permissions, [permission]: allowed };
  save(accounts);
}

export function removeAccount(id: string): Account[] {
  const accounts = load().filter((a) => a.id !== id);
  save(accounts);
  return accounts;
}
