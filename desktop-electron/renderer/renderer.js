const accountsEl = document.getElementById('accounts');
const emptyEl = document.getElementById('empty');
const addBtn = document.getElementById('addBtn');

const MAX_ACCOUNTS = 10;

const accounts = new Map();
const rows = new Map();
let activeId = null;

function updateAddButtonState() {
  const atLimit = accounts.size >= MAX_ACCOUNTS;
  addBtn.disabled = atLimit;
  addBtn.textContent = atLimit ? `Limit reached (${MAX_ACCOUNTS})` : '+ Add account';
}

function setUnreadBadge(id, count) {
  const row = rows.get(id);
  if (!row) return;
  const badge = row.querySelector('.badge');
  if (count > 0) {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
  }
}

function setActive(id) {
  activeId = id;
  document.querySelectorAll('.account-row').forEach((row) => {
    row.classList.toggle('active', row.dataset.id === id);
  });
  emptyEl.style.display = id ? 'none' : 'flex';
  if (id) window.multibite.activateAccount(accounts.get(id));
}

function renderRow(account) {
  accounts.set(account.id, account);

  const row = document.createElement('div');
  row.className = 'account-row';
  row.dataset.id = account.id;

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = account.label;
  row.appendChild(label);

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.style.display = 'none';
  row.appendChild(badge);

  const perms = document.createElement('span');
  perms.className = 'icon-btn perms';
  perms.textContent = '🔒';
  perms.title = 'Permissions';
  perms.addEventListener('click', (e) => {
    e.stopPropagation();
    openPermsDialog(account);
  });
  row.appendChild(perms);

  const remove = document.createElement('span');
  remove.className = 'icon-btn remove';
  remove.textContent = '✕';
  remove.title = 'Remove account';
  remove.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!confirm(`Remove "${account.label}"? This logs it out.`)) return;
    await window.multibite.removeAccount(account.id, account.partition);
    row.remove();
    rows.delete(account.id);
    accounts.delete(account.id);
    updateAddButtonState();
    if (activeId === account.id) setActive(null);
  });
  row.appendChild(remove);

  row.addEventListener('click', () => setActive(account.id));

  accountsEl.appendChild(row);
  rows.set(account.id, row);
  updateAddButtonState();
}

// WhatsApp Web doesn't get a right-click "Inspect" menu like a real browser
// does — use Cmd+Option+I (Chrome's own shortcut) to open DevTools for
// whichever account is currently active.
document.addEventListener('keydown', (e) => {
  if (e.metaKey && e.altKey && e.key.toLowerCase() === 'i' && activeId) {
    window.multibite.openDevTools(activeId);
  }
});

window.multibite.onUnreadUpdate((id, count) => setUnreadBadge(id, count));
window.multibite.onFocusAccount((id) => {
  if (accounts.has(id)) setActive(id);
});

async function init() {
  const list = await window.multibite.listAccounts();
  list.forEach(renderRow);
  if (list.length) setActive(list[0].id);
}

const addDialog = document.getElementById('addDialog');
const addDialogInput = document.getElementById('addDialogInput');

addBtn.addEventListener('click', () => {
  if (accounts.size >= MAX_ACCOUNTS) return;
  // The active account's content is a native view layered above the host
  // page, so this dialog would otherwise render underneath it.
  window.multibite.hideActiveView();
  addDialogInput.value = '';
  addDialog.showModal();
  addDialogInput.focus();
});

addDialog.addEventListener('close', async () => {
  window.multibite.restoreActiveView();
  if (addDialog.returnValue !== 'add') return;
  const label = addDialogInput.value;
  const account = await window.multibite.addAccount(label);
  renderRow(account);
  setActive(account.id);
});

const permsDialog = document.getElementById('permsDialog');
const permsAccountLabel = document.getElementById('permsAccountLabel');
const permNotifications = document.getElementById('permNotifications');
const permMedia = document.getElementById('permMedia');
let permsAccountId = null;

async function openPermsDialog(account) {
  permsAccountId = account.id;
  permsAccountLabel.textContent = account.label;
  const current = await window.multibite.getPermissions(account.id);
  permNotifications.checked = current.notifications;
  permMedia.checked = current.media;
  window.multibite.hideActiveView();
  permsDialog.showModal();
}

permNotifications.addEventListener('change', () => {
  if (permsAccountId) window.multibite.setPermission(permsAccountId, 'notifications', permNotifications.checked);
});
permMedia.addEventListener('change', () => {
  if (permsAccountId) window.multibite.setPermission(permsAccountId, 'media', permMedia.checked);
});

permsDialog.addEventListener('close', () => {
  window.multibite.restoreActiveView();
  permsAccountId = null;
});

init();
