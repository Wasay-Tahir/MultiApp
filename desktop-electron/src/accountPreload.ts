import { contextBridge, ipcRenderer } from 'electron';

// Passed in via webPreferences.additionalArguments when the view is created.
const arg = process.argv.find((a) => a.startsWith('--multiapp-account-id='));
const accountId = arg ? arg.split('=')[1] : '';

contextBridge.exposeInMainWorld('__multiappNotify', {
  onClick: () => ipcRenderer.send('notification-click', accountId),
});
