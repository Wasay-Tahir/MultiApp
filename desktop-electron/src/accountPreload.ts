import { contextBridge, ipcRenderer } from 'electron';

// Passed in via webPreferences.additionalArguments when the view is created.
const arg = process.argv.find((a) => a.startsWith('--multibite-account-id='));
const accountId = arg ? arg.split('=')[1] : '';

contextBridge.exposeInMainWorld('__multibiteNotify', {
  onClick: () => ipcRenderer.send('notification-click', accountId),
});
