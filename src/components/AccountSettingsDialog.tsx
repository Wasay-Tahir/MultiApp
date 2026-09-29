import { useEffect, useState } from 'react';
import { Bot, Globe, Headset, Loader2, Plus, Smartphone, Trash2, UserCheck, UserX } from 'lucide-react';
import type { AiMode, IgnoredContactDTO, InstanceDTO } from '../../shared/types';
import { api } from '@/lib/api';
import { cn, formatPhone } from '@/lib/utils';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';
import { Switch } from './ui/switch';

const MODES: { value: AiMode; title: string; description: string; icon: typeof Bot }[] = [
  { value: 'ALL', title: 'AI answers everyone', description: 'The bot replies to every new one-to-one chat on this number.', icon: Bot },
  {
    value: 'NEW_CONTACTS',
    title: 'AI only for new contacts',
    description: 'People who already had a WhatsApp chat with this number go straight to a human. First-time contacts get the bot.',
    icon: UserCheck,
  },
  { value: 'OFF', title: 'Human only', description: 'The bot never replies on this number. Every message alerts staff.', icon: Headset },
];

interface Props {
  instance: InstanceDTO | null;
  aiEnabled: boolean;
  onClose: () => void;
  onSaved: (instance: InstanceDTO) => void;
  onError: (err: unknown, title: string) => void;
  onNotice: (title: string, body?: string) => void;
}

export function AccountSettingsDialog({ instance, aiEnabled, onClose, onSaved, onError, onNotice }: Props) {
  const [saving, setSaving] = useState<string | null>(null);
  const [ignored, setIgnored] = useState<IgnoredContactDTO[] | null>(null);
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('');
  const [allAccounts, setAllAccounts] = useState(false);
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState('');

  useEffect(() => {
    if (!instance) return;
    setIgnored(null);
    api.ignored(instance.id).then(setIgnored).catch((err) => onError(err, 'Could not load ignore list'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance?.id]);

  if (!instance) return null;

  const save = async (key: string, patch: Parameters<typeof api.updateInstanceSettings>[1]) => {
    setSaving(key);
    try {
      onSaved(await api.updateInstanceSettings(instance.id, patch));
    } catch (err) {
      onError(err, 'Could not save setting');
    } finally {
      setSaving(null);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return;
    setAdding(true);
    try {
      const { entry, removedChats } = await api.addIgnored(instance.id, phone, label.trim(), allAccounts);
      setIgnored((list) => [entry, ...(list ?? []).filter((i) => i.id !== entry.id)]);
      setPhone('');
      setLabel('');
      onNotice(`${formatPhone(entry.phone)} ignored`, removedChats ? `Removed ${removedChats} chat${removedChats === 1 ? '' : 's'} from the inbox.` : undefined);
    } catch (err) {
      onError(err, 'Could not add number');
    } finally {
      setAdding(false);
    }
  };

  const remove = async (entry: IgnoredContactDTO) => {
    try {
      await api.removeIgnored(entry.id);
      setIgnored((list) => (list ?? []).filter((i) => i.id !== entry.id));
    } catch (err) {
      onError(err, 'Could not remove number');
    }
  };

  return (
    <Dialog open onClose={onClose} title={`${instance.displayName} settings`} description={instance.isDemo ? 'Demo account' : `Evolution instance: ${instance.instanceName}`} className="max-w-lg">
      <div className="max-h-[70vh] space-y-6 overflow-y-auto pr-1">
        {/* AI mode */}
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-wa-muted">Who the AI bot answers</h3>
          {!aiEnabled && (
            <p className="mb-2 rounded-lg bg-wa-warn/10 px-3 py-2 text-[12.5px] text-wa-warn">
              The AI ordering bot is temporarily disabled for every account. These options have no effect until it's turned back on.
            </p>
          )}
          <div role="radiogroup" className={cn('space-y-2', !aiEnabled && 'opacity-50')}>
            {MODES.map((m) => {
              const active = instance.aiMode === m.value;
              const Icon = m.icon;
              return (
                <button
                  key={m.value}
                  role="radio"
                  aria-checked={active}
                  disabled={saving !== null || !aiEnabled}
                  onClick={() => !active && void save('mode', { aiMode: m.value })}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed',
                    active ? 'border-wa-green bg-wa-green/10' : 'border-wa-border bg-wa-surface hover:border-wa-hover',
                  )}
                >
                  <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full', active ? 'bg-wa-green text-wa-bg' : 'bg-wa-hover text-wa-muted')}>
                    {saving === 'mode' && !active ? <Icon className="size-4 opacity-50" /> : <Icon className="size-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-wa-text">{m.title}</span>
                    <span className="block text-[12.5px] leading-snug text-wa-muted">{m.description}</span>
                  </span>
                  <span className={cn('mt-1 size-4 shrink-0 rounded-full border-2', active ? 'border-wa-green bg-wa-green shadow-[inset_0_0_0_2px_#111b21]' : 'border-wa-hover')} />
                </button>
              );
            })}
          </div>
          {instance.aiMode === 'NEW_CONTACTS' && !instance.isDemo && (
            <p className="mt-2 text-[12px] text-wa-muted">
              Contacts are checked once, on their first message, against the chat history WhatsApp synced when this number was paired. Staff
              can still switch the AI on for any chat.
            </p>
          )}
        </section>

        {/* Auto takeover */}
        <section className="flex items-start gap-3 rounded-xl bg-wa-surface p-3">
          <Smartphone className="mt-0.5 size-5 shrink-0 text-wa-muted" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-wa-text">Pause AI when staff reply from the phone</div>
            <div className="text-[12.5px] leading-snug text-wa-muted">
              If someone answers a customer directly in WhatsApp on the restaurant phone, that chat switches to Human Takeover — just like
              replying from this dashboard.
            </div>
          </div>
          <Switch
            checked={instance.autoTakeoverOnPhoneReply}
            disabled={saving !== null}
            onCheckedChange={(v) => void save('takeover', { autoTakeoverOnPhoneReply: v })}
            aria-label="Pause AI when staff reply from the phone"
          />
        </section>

        {/* Daily limit */}
        <section className="rounded-xl bg-wa-surface p-3">
          <div className="text-sm font-medium text-wa-text">Daily message limit</div>
          <div className="text-[12.5px] leading-snug text-wa-muted">
            MultiBite only replies to people who messaged this number in the last 24 h, and stops sending once this many messages went out today ({instance.sentToday} so far).
          </div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save('limit', { dailySendLimit: Number(limit) }).then(() => setLimit(''));
            }}
          >
            <Input value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder={`${instance.dailySendLimit}`} className="w-28 bg-wa-panel font-mono" />
            <Button type="submit" size="sm" disabled={saving !== null || Number(limit) < 10 || Number(limit) > 5000}>Set (10–5000)</Button>
          </form>
        </section>

        {/* Ignore list */}
        <section>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-wa-muted">Ignored numbers</h3>
          <p className="mb-3 text-[12.5px] text-wa-muted">
            Messages from these numbers never reach the bot or the inbox — e.g. family, suppliers or staff. Adding a number also removes its
            existing chat.
          </p>

          <form onSubmit={add} className="space-y-2 rounded-xl bg-wa-surface p-3">
            <div className="grid grid-cols-[1.2fr_1fr] gap-2">
              <div>
                <Label htmlFor="ig-phone" className="sr-only">Phone number</Label>
                <Input id="ig-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" className="bg-wa-panel font-mono" inputMode="tel" />
              </div>
              <div>
                <Label htmlFor="ig-label" className="sr-only">Label</Label>
                <Input id="ig-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (optional)" maxLength={60} className="bg-wa-panel" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-wa-muted">
                <input type="checkbox" checked={allAccounts} onChange={(e) => setAllAccounts(e.target.checked)} className="accent-[#00a884]" />
                Ignore on all accounts
              </label>
              <Button type="submit" size="sm" disabled={adding || !phone.trim()}>
                {adding ? <Loader2 className="animate-spin" /> : <Plus />}
                Ignore number
              </Button>
            </div>
          </form>

          <ul className="mt-2 divide-y divide-wa-border">
            {ignored === null && (
              <li className="flex justify-center py-4 text-wa-muted">
                <Loader2 className="size-4 animate-spin" />
              </li>
            )}
            {ignored?.length === 0 && <li className="py-4 text-center text-sm text-wa-muted">No ignored numbers.</li>}
            {ignored?.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 py-2.5">
                <UserX className="size-4 shrink-0 text-wa-muted" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-sm text-wa-text">{formatPhone(entry.phone)}</div>
                  <div className="flex items-center gap-1 truncate text-[11px] text-wa-muted">
                    {entry.label && <span className="text-wa-text/80">{entry.label} ·</span>}
                    {entry.instanceId === null ? (
                      <span className="flex items-center gap-1"><Globe className="size-3" />All accounts</span>
                    ) : (
                      'This account'
                    )}
                    {entry.createdBy && <span>· added by {entry.createdBy}</span>}
                  </div>
                </div>
                <Button size="iconSm" variant="ghost" onClick={() => void remove(entry)} aria-label={`Stop ignoring ${entry.phone}`} title="Stop ignoring">
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
