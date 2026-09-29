import { useEffect, useState } from 'react';
import { Bot, CircleCheck, CircleDashed, Loader2, Lock, MessagesSquare, Mic, Plug } from 'lucide-react';
import type { AuthUserDTO, ChatDTO, InstanceDTO, MetaDTO } from '../shared/types';
import { useMultiBite } from '@/hooks/useMultiBite';
import { api } from '@/lib/api';
import { requestNotificationPermission } from '@/lib/alerts';
import { cn } from '@/lib/utils';
import { AccountSwitcher } from '@/components/AccountSwitcher';
import { ChatList } from '@/components/ChatList';
import { ChatView } from '@/components/ChatView';
import { OrderInspector } from '@/components/OrderInspector';
import { QrModal } from '@/components/QrModal';
import { AddInstanceModal } from '@/components/AddInstanceModal';
import { SimulatorModal } from '@/components/SimulatorModal';
import { Toaster } from '@/components/Toaster';
import { LoginScreen } from '@/components/LoginScreen';
import { ConfirmAccountAction, type AccountAction } from '@/components/ConfirmAccountAction';
import { AccountSettingsDialog } from '@/components/AccountSettingsDialog';
import { IgnoreContactDialog } from '@/components/IgnoreContactDialog';

type MobilePane = 'accounts' | 'chats' | 'chat';

function ServiceRow({ ok, label, icon: Icon, hint }: { ok: boolean; label: string; icon: typeof Bot; hint: string }) {
  return (
    <li className="flex items-center gap-3 rounded-lg bg-wa-surface/60 px-3 py-2 text-left">
      <Icon className="size-4 text-wa-muted" />
      <span className="flex-1 text-sm">{label}</span>
      {ok ? (
        <span className="flex items-center gap-1 text-xs text-wa-green"><CircleCheck className="size-3.5" />Connected</span>
      ) : (
        <span className="flex items-center gap-1 text-xs text-wa-muted" title={hint}><CircleDashed className="size-3.5" />Stub</span>
      )}
    </li>
  );
}

function EmptyCanvas({ meta }: { meta: MetaDTO | null }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 border-l border-wa-border bg-wa-panel px-8 text-center">
      <div className="flex size-24 items-center justify-center rounded-full bg-wa-green/10">
        <MessagesSquare className="size-11 text-wa-green" />
      </div>
      <div>
        <h2 className="text-[28px] font-light text-wa-text">MultiBite</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-wa-muted">
          Manage every restaurant WhatsApp number from one place. The AI bot takes orders automatically — flip any chat to
          <b className="text-wa-warn"> Human Takeover</b> to reply yourself.
        </p>
      </div>
      {meta && (
        <ul className="w-full max-w-xs space-y-1.5">
          <ServiceRow ok={meta.evolutionConfigured} label="Evolution API" icon={Plug} hint="Set EVO_API_URL + EVO_GLOBAL_KEY" />
          <ServiceRow ok={meta.sttConfigured} label="Speech-to-text" icon={Mic} hint="Set STT_SERVICE_URL" />
          <ServiceRow ok={meta.aiBotConfigured} label="AI chat bot" icon={Bot} hint="Set AI_BOT_URL" />
        </ul>
      )}
      <p className="flex items-center gap-1.5 text-xs text-wa-muted/80">
        <Lock className="size-3" /> Messages flow through your own Evolution API server
      </p>
    </div>
  );
}

interface DashboardProps {
  user: AuthUserDTO;
  onSignOut: () => void;
  onAuthRequired: () => void;
}

export function Dashboard({ user, onSignOut, onAuthRequired }: DashboardProps) {
  const s = useMultiBite(true, user);
  const [pane, setPane] = useState<MobilePane>('chats');
  const [inspectorOpen, setInspectorOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1536);
  const [addOpen, setAddOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [pairingId, setPairingId] = useState<string | null>(null);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [ignoreTarget, setIgnoreTarget] = useState<ChatDTO | null>(null);

  useEffect(() => {
    if (s.authError) onAuthRequired();
  }, [s.authError, onAuthRequired]);

  // Ask for desktop-notification permission on the first user interaction.
  useEffect(() => {
    const once = () => void requestNotificationPermission();
    window.addEventListener('pointerdown', once, { once: true });
    return () => window.removeEventListener('pointerdown', once);
  }, []);

  // Tab title reflects unread count across all accounts.
  useEffect(() => {
    const unread = s.instances.reduce((n, i) => n + i.unreadCount, 0);
    document.title = unread ? `(${unread}) MultiBite` : 'MultiBite';
  }, [s.instances]);

  const pairingInstance = s.instances.find((i) => i.id === pairingId) ?? null;
  const demoMode = s.meta?.demoMode ?? false;
  const showSimulator = demoMode || import.meta.env.DEV || Boolean(s.selectedInstance?.isDemo);

  const createInstance = async (instanceName: string, displayName: string) => {
    const { instance, qr } = await api.createInstance(instanceName, displayName);
    s.setInstances((list) => (list.some((i) => i.id === instance.id) ? list : [...list, instance]));
    if (qr) s.setQr((q) => ({ ...q, [instance.id]: { instanceId: instance.id, instanceName: instance.instanceName, ...qr } }));
    setAddOpen(false);
    s.selectInstance(instance.id);
    if (instance.status !== 'open') setPairingId(instance.id);
    s.pushToast({ title: `${displayName} added`, tone: 'success' }, 3000);
  };

  const refreshStatus = async (inst: InstanceDTO) => {
    try {
      const { status } = await api.refreshInstance(inst.id);
      s.pushToast({ title: `${inst.displayName}: ${status}`, tone: status === 'open' ? 'success' : 'info' }, 3000);
    } catch (err) {
      s.reportError(err, 'Could not refresh status');
    }
  };

  const [accountAction, setAccountAction] = useState<AccountAction | null>(null);
  const requestAccountAction = (kind: AccountAction['kind'], instance: InstanceDTO) => {
    setPairingId(null);
    setAccountAction({ kind, instance });
  };

  const runAccountAction = async ({ kind, instance }: AccountAction) => {
    try {
      if (kind === 'unpair') {
        await api.logoutInstance(instance.id);
        s.setInstances((list) => list.map((i) => (i.id === instance.id ? { ...i, status: 'close' } : i)));
        s.setQr(({ [instance.id]: _stale, ...rest }) => rest);
        s.pushToast({ title: `${instance.displayName} unpaired`, body: 'Scan a new QR code to reconnect it.', tone: 'success' }, 4000);
      } else {
        const { warning } = await api.deleteInstance(instance.id);
        const remaining = s.instances.filter((i) => i.id !== instance.id);
        s.setInstances(remaining);
        if (s.selectedInstance?.id === instance.id && remaining[0]) s.selectInstance(remaining[0].id);
        s.pushToast(
          warning
            ? { title: `${instance.displayName} removed with a warning`, body: warning, tone: 'warn' }
            : { title: `${instance.displayName} removed`, tone: 'success' },
          warning ? 10000 : 4000,
        );
      }
      setAccountAction(null);
    } catch (err) {
      s.reportError(err, kind === 'unpair' ? 'Could not unpair account' : 'Could not remove account');
    }
  };

  const chat = s.selectedChat;

  return (
    <div className="flex h-full overflow-hidden bg-wa-bg">
      {/* 1 · Account switcher */}
      <AccountSwitcher
        className={cn('w-full shrink-0 md:flex md:w-[272px]', pane === 'accounts' ? 'flex' : 'hidden')}
        meta={s.meta}
        instances={s.instances}
        selectedId={s.selectedInstance?.id ?? null}
        connected={s.connected}
        onSelect={(id) => {
          s.selectInstance(id);
          setPane('chats');
        }}
        onAdd={() => setAddOpen(true)}
        onPair={(inst) => setPairingId(inst.id)}
        onRefresh={refreshStatus}
        onUnpair={(inst) => requestAccountAction('unpair', inst)}
        onRemove={(inst) => requestAccountAction('remove', inst)}
        onSettings={(inst) => setSettingsId(inst.id)}
        user={s.user}
        canManageAccounts={s.canManageAccounts}
        onSignOut={onSignOut}
        soundOn={s.soundOn}
        onSoundChange={s.setSoundOn}
      />

      {/* 2 · Chat inbox */}
      <ChatList
        className={cn(
          'w-full shrink-0 md:w-[340px] xl:w-[380px]',
          pane === 'accounts' ? 'hidden md:flex' : pane === 'chats' ? 'flex' : 'hidden lg:flex',
        )}
        instance={s.selectedInstance}
        chats={s.chats}
        loading={s.chatsLoading}
        selectedChatId={chat?.id ?? null}
        typing={s.typing}
        onSelect={(id) => {
          s.setSelectedChatId(id);
          setPane('chat');
        }}
        onBack={() => setPane('accounts')}
        onSimulate={showSimulator ? () => setSimOpen(true) : undefined}
      />

      {/* 3 · Conversation canvas */}
      {chat ? (
        <ChatView
          className={cn('min-w-0 flex-1', pane === 'chat' ? 'flex' : 'hidden lg:flex')}
          chat={chat}
          messages={s.messages}
          orders={s.orders}
          loading={s.messagesLoading}
          typing={Boolean(s.typing[chat.id])}
          agentName={s.agentName}
          accountAiMode={s.selectedInstance?.aiMode ?? 'ALL'}
          aiEnabled={s.meta?.aiEnabled ?? false}
          canIgnore={s.canManageAccounts}
          onIgnore={() => setIgnoreTarget(chat)}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onToggleAi={(v) => void s.toggleAi(chat.id, v)}
          onSend={(text) => s.sendMessage(chat.id, text)}
          onBack={() => {
            setPane('chats');
            s.setSelectedChatId(null);
          }}
        />
      ) : (
        <div className="hidden min-w-0 flex-1 lg:block">
          <EmptyCanvas meta={s.meta} />
        </div>
      )}

      {/* 4 · Order inspector (inline on 2xl, overlay below) */}
      {chat && inspectorOpen && (
        <>
          <div className="fixed inset-0 z-30 bg-black/50 2xl:hidden" onClick={() => setInspectorOpen(false)} />
          <OrderInspector
            className="fixed inset-y-0 right-0 z-40 w-full animate-slide-in sm:w-[380px] 2xl:static 2xl:z-auto 2xl:w-[360px] 2xl:shrink-0 2xl:animate-none"
            chat={chat}
            orders={s.orders}
            onUpdateStatus={s.updateOrderStatus}
            onClose={() => setInspectorOpen(false)}
          />
        </>
      )}

      <AddInstanceModal open={addOpen} onClose={() => setAddOpen(false)} onCreate={createInstance} demoMode={demoMode} />
      <QrModal
        instance={pairingInstance}
        qr={pairingId ? s.qr[pairingId] : undefined}
        demoMode={demoMode}
        onFetch={s.fetchQr}
        onRefreshStatus={refreshStatus}
        onLogout={(inst) => requestAccountAction('unpair', inst)}
        onDelete={(inst) => requestAccountAction('remove', inst)}
        onClose={() => setPairingId(null)}
      />
      {showSimulator && (
        <SimulatorModal
          key={chat?.id ?? 'new'}
          open={simOpen}
          instance={s.selectedInstance}
          defaults={chat ? { phone: chat.phone, name: chat.customerName } : undefined}
          onClose={() => setSimOpen(false)}
          onSimulate={async (req) => {
            try {
              await api.simulate(req);
            } catch (err) {
              s.reportError(err, 'Simulation failed');
            }
          }}
        />
      )}
      <AccountSettingsDialog
        instance={s.instances.find((i) => i.id === settingsId) ?? null}
        aiEnabled={s.meta?.aiEnabled ?? false}
        onClose={() => setSettingsId(null)}
        onSaved={(inst) => s.setInstances((list) => list.map((i) => (i.id === inst.id ? inst : i)))}
        onError={s.reportError}
        onNotice={(title, body) => s.pushToast({ title, body, tone: 'success' }, 4000)}
      />
      <IgnoreContactDialog
        chat={ignoreTarget}
        accountName={s.selectedInstance?.displayName ?? 'this account'}
        onCancel={() => setIgnoreTarget(null)}
        onConfirm={async (target, allAccounts) => {
          try {
            await api.ignoreChat(target.id, allAccounts);
            setIgnoreTarget(null);
            setPane('chats');
            s.pushToast({ title: `${target.customerName ?? '+' + target.phone} ignored`, body: 'Their messages will no longer appear here.', tone: 'success' }, 4000);
          } catch (err) {
            s.reportError(err, 'Could not ignore contact');
          }
        }}
      />
      <ConfirmAccountAction action={accountAction} onCancel={() => setAccountAction(null)} onConfirm={runAccountAction} />
      <Toaster toasts={s.toasts} onDismiss={s.dismissToast} />
    </div>
  );
}

type AuthState = { status: 'checking' } | { status: 'signed-out'; expired: boolean } | { status: 'signed-in'; user: AuthUserDTO };

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' });

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then(({ user }) => !cancelled && setAuth({ status: 'signed-in', user }))
      .catch(() => !cancelled && setAuth({ status: 'signed-out', expired: false }));
    return () => {
      cancelled = true;
    };
  }, []);

  const signOut = async () => {
    await api.logout().catch(() => undefined);
    setAuth({ status: 'signed-out', expired: false });
  };

  if (auth.status === 'checking') {
    return (
      <div className="flex h-full items-center justify-center bg-wa-bg text-wa-muted">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  }
  if (auth.status === 'signed-out') {
    return <LoginScreen sessionExpired={auth.expired} onSignedIn={(user) => setAuth({ status: 'signed-in', user })} />;
  }
  return (
    <Dashboard
      key={auth.user.id}
      user={auth.user}
      onSignOut={() => void signOut()}
      onAuthRequired={() => setAuth({ status: 'signed-out', expired: true })}
    />
  );
}
