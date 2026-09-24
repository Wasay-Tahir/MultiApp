import { useState } from 'react';
import { Loader2, MessageSquareText, Mic } from 'lucide-react';
import type { InstanceDTO, SimulateRequest } from '../../shared/types';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { Input, Label, Textarea } from './ui/input';
import { Tabs } from './ui/tabs';

interface Props {
  open: boolean;
  instance: InstanceDTO | null;
  defaults?: { phone: string; name: string | null };
  onClose: () => void;
  onSimulate: (req: SimulateRequest) => Promise<void>;
}

const PRESETS = [
  'Hi, what is on the menu?',
  '2 pepperoni pizzas and a coke please',
  '42 Wallaby Way, Sydney',
  'Yes, confirm',
  'Can I speak to a manager?',
];

/** Injects an Evolution-shaped webhook through the real pipeline — for demos and QA. */
export function SimulatorModal({ open, instance, defaults, onClose, onSimulate }: Props) {
  const [kind, setKind] = useState<'text' | 'audio'>('text');
  const [phone, setPhone] = useState(defaults?.phone ?? '15551234567');
  const [name, setName] = useState(defaults?.name ?? 'Test Customer');
  const [text, setText] = useState('');
  const [fromMe, setFromMe] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instance || !text.trim()) return;
    setBusy(true);
    try {
      await onSimulate({ instanceId: instance.id, phone, name, kind: fromMe ? 'text' : kind, text: text.trim(), fromMe });
      setText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Simulate inbound customer message"
      description={instance ? `Sends a fake Evolution webhook to ${instance.displayName}` : undefined}
    >
      <form onSubmit={submit} className="space-y-4">
        <Tabs
          value={kind}
          onChange={setKind}
          items={[
            { value: 'text', label: <><MessageSquareText className="size-3.5" />Text</> },
            { value: 'audio', label: <><Mic className="size-3.5" />Voice note</> },
          ]}
        />
        <label className="flex cursor-pointer items-center gap-2 text-xs text-wa-muted">
          <input type="checkbox" checked={fromMe} onChange={(e) => setFromMe(e.target.checked)} className="accent-[#00a884]" />
          Send as staff replying from the restaurant phone (tests auto-takeover)
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="sim-phone">Customer phone</Label>
            <Input id="sim-phone" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))} className="font-mono" />
          </div>
          <div>
            <Label htmlFor="sim-name">Push name</Label>
            <Input id="sim-name" value={name ?? ''} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <div>
          <Label htmlFor="sim-text">{kind === 'audio' ? 'What the customer says (becomes the STT transcript)' : 'Message'}</Label>
          <Textarea id="sim-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or pick a preset…" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                type="button"
                key={p}
                onClick={() => setText(p)}
                className="rounded-full bg-wa-surface px-2.5 py-1 text-[11px] text-wa-muted hover:bg-wa-hover hover:text-wa-text"
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={busy || !text.trim() || !instance}>
            {busy && <Loader2 className="animate-spin" />}
            {fromMe ? 'Send as staff (phone)' : 'Send as customer'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
