import { contextBridge, ipcRenderer } from 'electron';
import type { Account } from './store';

contextBridge.exposeInMainWorld('multibite', {
  listAccounts: (): Promise<Account[]> => ipcRenderer.invoke('accounts:list'),
  addAccount: (label: string): Promise<Account> => ipcRenderer.invoke('accounts:add', label),
  removeAccount: (id: string, partition: string): Promise<Account[]> =>
    ipcRenderer.invoke('accounts:remove', id, partition),
  activateAccount: (account: Account): void => ipcRenderer.send('accounts:activate', account),
  openDevTools: (id: string): void => ipcRenderer.send('accounts:devtools', id),
  hideActiveView: (): void => ipcRenderer.send('accounts:hide-active'),
  restoreActiveView: (): void => ipcRenderer.send('accounts:restore-active'),
  onUnreadUpdate: (callback: (id: string, count: number) => void): void => {
    ipcRenderer.on('unread-update', (_e, payload: { id: string; count: number }) => {
      callback(payload.id, payload.count);
    });
  },
});
