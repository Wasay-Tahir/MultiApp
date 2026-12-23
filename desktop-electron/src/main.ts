import { app, BrowserWindow, dialog, ipcMain, session, WebContentsView } from 'electron';
import { join } from 'node:path';
import { Account, addAccount, listAccounts, PermissionName, removeAccount, savePermission } from './store';

const SITE_URL = 'https://www.linkedin.com/login/';

// Asked for by the site itself and harmless, so granted without a prompt:
// fullscreen video and "copy link" buttons.
const AUTO_ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write']);

// Must match #sidebar's width in renderer/index.html.
const SIDEBAR_WIDTH = 240;

let win: BrowserWindow | null = null;
const views = new Map<string, WebContentsView>();
let activeId: string | null = null;

// Per-account permission decisions, keyed by account id then permission name.
// An in-memory cache of what's saved in accounts.json, because Chromium's
// permission checks are synchronous and frequent.
const permissionState = new Map<string, Map<string, boolean>>();
function getDecisions(accountId: string): Map<string, boolean> {
  let m = permissionState.get(accountId);
  if (!m) {
    const saved = listAccounts().find((a) => a.id === accountId)?.permissions ?? {};
    m = new Map(Object.entries(saved));
    permissionState.set(accountId, m);
  }
  return m;
}

function setDecision(accountId: string, permission: PermissionName, allowed: boolean) {
  getDecisions(accountId).set(permission, allowed);
  savePermission(accountId, permission, allowed);
}

function contentBounds() {
  if (!win) return { x: SIDEBAR_WIDTH, y: 0, width: 0, height: 0 };
  const { width, height } = win.getContentBounds();
  return { x: SIDEBAR_WIDTH, y: 0, width: Math.max(0, width - SIDEBAR_WIDTH), height };
}

function createAccountView(account: Account): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      partition: account.partition,
      preload: join(__dirname, 'accountPreload.js'),
      additionalArguments: [`--multiapp-account-id=${account.id}`],
    },
  });
  const contents = view.webContents;
  // Drop the app and Electron tokens so the site sees the plain, current Chrome
  // this really is, instead of flagging an unknown browser.
  contents.setUserAgent(contents.getUserAgent().replace(/ (?:Electron|multilink[\w-]*)\/\S+/gi, ''));

  // LinkedIn's own notifications have no idea our app hosts several
  // accounts. Wrap the page's Notification constructor (injected into the
  // page's own JS world, not the isolated preload world) so we can tag the
  // title with the account and route a click back to switching to it.
  contents.on('dom-ready', () => {
    contents
      .executeJavaScript(
        `(function() {
          if (window.__multiappPatched) return;
          window.__multiappPatched = true;
          var Original = window.Notification;
          function Patched(title, options) {
            var n = new Original(${JSON.stringify(`[${account.label}] `)} + title, options);
            n.addEventListener('click', function () { window.__multiappNotify.onClick(); });
            return n;
          }
          Patched.prototype = Original.prototype;
          Object.defineProperty(Patched, 'permission', { get: function () { return Original.permission; } });
          Patched.requestPermission = Original.requestPermission.bind(Original);
          window.Notification = Patched;
        })();`
      )
      .catch(() => {});
  });

  // Ask before granting notifications or mic/camera, the same way a real
  // browser would — each is asked once per account and remembered across
  // restarts. The Permissions panel can change it later.
  const ses = contents.session;
  const decisions = getDecisions(account.id);

  async function askOnce(permission: PermissionName, message: string, detail: string): Promise<boolean> {
    if (decisions.has(permission)) return decisions.get(permission)!;
    // Deliberately not passing `win` as the parent here: a window-modal
    // dialog that fails to display or dismiss correctly (seen on Windows)
    // locks the entire main window until it resolves. A standalone dialog
    // can't do that.
    const result = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Allow', 'Block'],
      defaultId: 0,
      cancelId: 1,
      title: 'Permission request',
      message,
      detail,
    });
    const allowed = result.response === 0;
    setDecision(account.id, permission, allowed);
    return allowed;
  }

  ses.setPermissionRequestHandler(async (_wc, permission, callback) => {
    if (AUTO_ALLOWED.has(permission)) {
      callback(true);
      return;
    }
    if (permission === 'notifications') {
      callback(
        await askOnce(
          permission,
          'www.linkedin.com wants to send notifications',
          `Allow desktop notifications on "${account.label}"?`
        )
      );
      return;
    }
    if (permission === 'media') {
      callback(
        await askOnce(
          permission,
          'www.linkedin.com wants to use your microphone and camera',
          `Allow "${account.label}" to access your mic/camera?`
        )
      );
      return;
    }
    callback(false);
  });

  ses.setPermissionCheckHandler((_wc, permission) => {
    if (AUTO_ALLOWED.has(permission)) return true;
    if (permission !== 'notifications' && permission !== 'media') return false;
    return decisions.get(permission) ?? false;
  });

  contents.on('page-title-updated', (_e, title) => {
    const match = title.match(/^\((\d+)\+?\)/);
    const count = match ? parseInt(match[1], 10) : 0;
    win?.webContents.send('unread-update', { id: account.id, count });
  });

  contents.loadURL(SITE_URL);
  return view;
}

/** Returns the account's view, creating it (and starting to load LinkedIn) if needed. */
function ensureView(account: Account): WebContentsView {
  let view = views.get(account.id);
  if (!view) {
    view = createAccountView(account);
    view.setBounds(contentBounds());
    views.set(account.id, view);
  }
  return view;
}

function activateView(account: Account) {
  if (!win) return;

  if (activeId && activeId !== account.id) {
    const previous = views.get(activeId);
    if (previous) win.contentView.removeChildView(previous);
  }

  const view = ensureView(account);
  view.setBounds(contentBounds());
  win.contentView.addChildView(view);
  activeId = account.id;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    title: 'MultiLink',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadFile(join(__dirname, '..', 'renderer', 'index.html'));

  // Load every account up front, not just the visible one, so notifications
  // and unread badges work for all of them. Waits for the sidebar so it's
  // there to receive the badge updates.
  win.webContents.once('did-finish-load', () => {
    listAccounts().forEach(ensureView);
  });

  // Views aren't destroyed along with their window, so close them here;
  // otherwise they'd keep running and post updates to a dead window.
  win.on('closed', () => {
    win = null;
    activeId = null;
    for (const view of views.values()) view.webContents.close();
    views.clear();
  });

  win.on('resize', () => {
    if (activeId) views.get(activeId)?.setBounds(contentBounds());
  });
}

ipcMain.handle('accounts:list', () => listAccounts());
ipcMain.handle('accounts:add', (_e, label: string) => addAccount(label));
ipcMain.handle('accounts:remove', (_e, id: string, partition: string) => {
  const updated = removeAccount(id);
  const view = views.get(id);
  if (view) {
    win?.contentView.removeChildView(view);
    views.delete(id);
    // Detaching alone leaves the page running (and logged in) in the background.
    view.webContents.close();
  }
  if (activeId === id) activeId = null;
  permissionState.delete(id);
  session.fromPartition(partition).clearStorageData().catch(() => {});
  return updated;
});
ipcMain.on('accounts:activate', (_e, account: Account) => activateView(account));
ipcMain.on('accounts:devtools', (_e, id: string) => views.get(id)?.webContents.openDevTools());

ipcMain.on('notification-click', (_e, accountId: string) => {
  if (!win || !accountId) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  // The renderer owns the sidebar's active-row UI state, so ask it to switch
  // rather than calling activateView() directly here.
  win.webContents.send('focus-account', accountId);
});

ipcMain.handle('permissions:get', (_e, accountId: string) => {
  const decisions = getDecisions(accountId);
  return {
    notifications: decisions.get('notifications') ?? false,
    media: decisions.get('media') ?? false,
  };
});
ipcMain.on('permissions:set', (_e, accountId: string, permission: PermissionName, value: boolean) => {
  setDecision(accountId, permission, value);
});

// The active account's WebContentsView is a native layer on top of the
// window, outside the host page's own DOM stacking — an HTML <dialog> in the
// host page can't render above it. Hide it while a host-page dialog is open.
ipcMain.on('accounts:hide-active', () => {
  if (!win || !activeId) return;
  const view = views.get(activeId);
  if (view) win.contentView.removeChildView(view);
});
ipcMain.on('accounts:restore-active', () => {
  if (!win || !activeId) return;
  const view = views.get(activeId);
  if (view) {
    view.setBounds(contentBounds());
    win.contentView.addChildView(view);
  }
});

// Windows ties toast notifications to a registered AppUserModelID — without
// this, a portable/unregistered .exe won't show them at all (same root cause
// class as the unregistered-app notification failure we hit on macOS).
if (process.platform === 'win32') {
  app.setAppUserModelId('com.multilink.desktop');
}

// Without this, every launch (double-clicking the shortcut again, a stray
// second install run, etc.) spawns a whole separate Electron process tree
// instead of focusing the existing window — the resource usage adds up fast.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
  });
}

/** Writes every account's cookies and site storage to disk, so logins survive. */
async function flushAccounts(): Promise<void> {
  const sessions = listAccounts().map((a) => session.fromPartition(a.partition));
  sessions.forEach((s) => s.flushStorageData());
  await Promise.all(sessions.map((s) => s.cookies.flushStore()));
}

// On Windows, Chromium's own cleanup often hangs forever after the app has quit
// with this site open, leaving an invisible process that holds the
// single-instance lock, so the app can't be reopened. Save everything, then end
// the process ourselves instead of going through that cleanup.
if (process.platform === 'win32' && gotLock) {
  app.on('will-quit', (event) => {
    event.preventDefault();
    const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
    Promise.race([flushAccounts(), timeout])
      .catch(() => {})
      // flushStorageData() doesn't report when it's done; give it a moment.
      .then(() => setTimeout(() => process.kill(process.pid, 'SIGKILL'), 300));
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
