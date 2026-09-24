import { Bell, BellOff, BotOff, LogOut, MoreVertical, Settings2, ShieldCheck, UserCheck, Plus, QrCode, RefreshCw, Store, Trash2, UserRound, Wifi, WifiOff } from 'lucide-react';
import type { AuthUserDTO, ConnectionStatus, InstanceDTO, MetaDTO } from '../../shared/types';
import { Avatar } from './ui/avatar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { DropdownMenu } from './ui/dropdown';
import { cn, formatPhone } from '@/lib/utils';

const STATUS_META: Record<ConnectionStatus, { label: string; dot: string; text: string }> = {
  open: { label: 'Online', dot: 'bg-wa-green', text: 'text-wa-green' },
  connecting: { label: 'Connecting', dot: 'bg-wa-warn animate-pulse', text: 'text-wa-warn' },
  close: { label: 'Offline', dot: 'bg-wa-danger', text: 'text-wa-danger' },
};

interface Props {
  meta: MetaDTO | null;
  instances: InstanceDTO[];
  selectedId: string | null;
  connected: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onPair: (instance: InstanceDTO) => void;
  onRefresh: (instance: InstanceDTO) => void;
  onUnpair: (instance: InstanceDTO) => void;
  onRemove: (instance: InstanceDTO) => void;
  onSettings: (instance: InstanceDTO) => void;
  user: AuthUserDTO;
  canManageAccounts: boolean;
  onSignOut: () => void;
  soundOn: boolean;
  onSoundChange: (v: boolean) => void;
  className?: string;
}

export function AccountSwitcher(props: Props) {
  const { meta, instances, selectedId, connected, onSelect, onAdd, onPair, onRefresh, onUnpair, onRemove } = props;
  const max = meta?.maxInstances ?? 10;
  const online = instances.filter((i) => i.status === 'open' && !i.isDemo).length;
  const real = instances.filter((i) => !i.isDemo).length;

  return (
    <aside className={cn('flex h-full flex-col border-r border-wa-border bg-wa-surface', props.className)}>
      {/* Brand */}
      <div className="flex items-center gap-3 px-4 pb-3 pt-4">
        <div className="flex size-9 items-center justify-center rounded-xl bg-wa-green text-wa-bg">
          <Store className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold leading-tight">MultiBite</div>
          <div className="flex items-center gap-1.5 text-[11px] text-wa-muted">
            {connected ? <Wifi className="size-3 text-wa-green" /> : <WifiOff className="size-3 text-wa-danger" />}
            {connected ? 'Live' : 'Reconnecting…'}
            {meta?.demoMode && <Badge variant="info" size="sm" className="ml-1">DEMO</Badge>}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between px-4 pb-2 pt-1 text-[11px] font-medium uppercase tracking-wider text-wa-muted">
        <span>Accounts</span>
        <span className="tabular-nums">
          {online}/{real} online · max {max}
        </span>
      </div>

      {/* Instance list */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2" aria-label="WhatsApp accounts">
        {instances.map((inst) => {
          const s = STATUS_META[inst.status];
          const active = inst.id === selectedId;
          return (
            <div
              key={inst.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(inst.id)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(inst.id)}
              className={cn(
                'group flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors',
                active ? 'bg-wa-hover' : 'hover:bg-wa-hover/60',
              )}
            >
              <Avatar name={inst.displayName} seed={inst.instanceName} src={inst.profilePic} size={40}>
                <span className={cn('absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-wa-surface', s.dot)} title={s.label} />
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={cn('truncate text-sm', active ? 'font-semibold text-wa-text' : 'text-wa-text/90')}>{inst.displayName}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-wa-muted">
                  {inst.isDemo ? (
                    <Badge variant="info" size="sm" title="Simulated account — messages are recorded locally, nothing is sent to WhatsApp">
                      DEMO
                    </Badge>
                  ) : (
                    <span className={s.text}>{s.label}</span>
                  )}
                  {inst.aiMode === 'OFF' && (
                    <span className="flex items-center gap-0.5 text-wa-warn" title="AI bot is off for this account (human only)">
                      <BotOff className="size-3" />
                    </span>
                  )}
                  {inst.aiMode === 'NEW_CONTACTS' && (
                    <span className="flex items-center gap-0.5 text-sky-300" title="AI answers new contacts only">
                      <UserCheck className="size-3" />
                    </span>
                  )}
                  {inst.phoneNumber && <span className="truncate">· {formatPhone(inst.phoneNumber)}</span>}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                {inst.unreadCount > 0 && <Badge size="count">{inst.unreadCount > 99 ? '99+' : inst.unreadCount}</Badge>}
                {inst.humanChats > 0 && (
                  <Badge variant="human" size="sm" title={`${inst.humanChats} chat(s) in human takeover`}>
                    <UserRound />
                    {inst.humanChats}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                {inst.status !== 'open' && !inst.isDemo && props.canManageAccounts && (
                  <Button size="iconSm" variant="ghost" title="Pair via QR code" aria-label={`Pair ${inst.displayName} via QR code`} onClick={() => onPair(inst)}>
                    <QrCode />
                  </Button>
                )}
                <DropdownMenu
                  label={`${inst.displayName} actions`}
                  items={[
                    { label: 'Pair via QR code', icon: <QrCode />, onSelect: () => onPair(inst), hidden: inst.status === 'open' || inst.isDemo || !props.canManageAccounts },
                    { label: 'Connection details', icon: <QrCode />, onSelect: () => onPair(inst), hidden: inst.status !== 'open' || inst.isDemo || !props.canManageAccounts },
                    { label: 'Settings', icon: <Settings2 />, onSelect: () => props.onSettings(inst), hidden: !props.canManageAccounts },
                    { label: 'Refresh status', icon: <RefreshCw />, onSelect: () => onRefresh(inst), hidden: inst.isDemo },
                    { label: 'Unpair (log out)', icon: <LogOut />, onSelect: () => onUnpair(inst), tone: 'warn', hidden: inst.status === 'close' || inst.isDemo || !props.canManageAccounts },
                    { label: 'Remove account', icon: <Trash2 />, onSelect: () => onRemove(inst), tone: 'danger', hidden: !props.canManageAccounts },
                  ]}
                  trigger={({ open, toggle, ref }) => (
                    <Button
                      ref={ref}
                      size="iconSm"
                      variant="ghost"
                      onClick={toggle}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      aria-label={`${inst.displayName} actions`}
                      title="Account actions"
                      className={cn('opacity-60 group-hover:opacity-100', open && 'bg-wa-hover opacity-100')}
                    >
                      <MoreVertical />
                    </Button>
                  )}
                />
              </div>
            </div>
          );
        })}

        {instances.length === 0 && (
          <div className="px-3 py-8 text-center text-sm text-wa-muted">No accounts yet. Add your first restaurant number.</div>
        )}
      </nav>

      <div className="space-y-2 border-t border-wa-border p-3">
        {props.canManageAccounts && (
          <Button className="w-full" variant="secondary" onClick={onAdd} disabled={real >= max}>
            <Plus />
            {real >= max ? `Limit of ${max} reached` : 'Add account'}
          </Button>
        )}

        <div className="flex items-center gap-2.5 rounded-xl bg-wa-panel/60 p-2">
          <Avatar name={props.user.name} seed={props.user.email} size={32} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[13px] text-wa-text">{props.user.name}</div>
            <div className="flex items-center gap-1 truncate text-[11px] text-wa-muted">
              {props.user.role === 'ADMIN' && <ShieldCheck className="size-3 text-wa-green" />}
              {props.user.role === 'ADMIN' ? 'Admin' : 'Agent'} · {props.user.email}
            </div>
          </div>
          <Button
            size="iconSm"
            variant="ghost"
            onClick={() => props.onSoundChange(!props.soundOn)}
            title={props.soundOn ? 'Mute takeover alerts' : 'Unmute takeover alerts'}
            aria-label={props.soundOn ? 'Mute takeover alerts' : 'Unmute takeover alerts'}
          >
            {props.soundOn ? <Bell /> : <BellOff />}
          </Button>
          <Button size="iconSm" variant="ghost" onClick={props.onSignOut} title="Sign out" aria-label="Sign out">
            <LogOut />
          </Button>
        </div>
      </div>
    </aside>
  );
}
