import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface Account {
  id: string;
  label: string;
  partition: string;
  createdAt: string;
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
  writeFileSync(filePath(), JSON.stringify(accounts, null, 2), 'utf8');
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

export function removeAccount(id: string): Account[] {
  const accounts = load().filter((a) => a.id !== id);
  save(accounts);
  return accounts;
}
