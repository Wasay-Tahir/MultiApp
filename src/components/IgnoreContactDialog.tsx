import { useState } from 'react';
import { Loader2, UserX } from 'lucide-react';
import type { ChatDTO } from '../../shared/types';
import { formatPhone } from '@/lib/utils';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';

interface Props {
  chat: ChatDTO | null;
  accountName: string;
  onCancel: () => void;
  onConfirm: (chat: ChatDTO, allAccounts: boolean) => Promise<void>;
}

export function IgnoreContactDialog({ chat, accountName, onCancel, onConfirm }: Props) {
  const [allAccounts, setAllAccounts] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!chat) return null;
  const who = chat.customerName ? `${chat.customerName} (${formatPhone(chat.phone)})` : formatPhone(chat.phone);

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(chat, allAccounts);
      setAllAccounts(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !busy && onCancel()}
      title="Ignore this contact?"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void confirm()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <UserX />}
            Ignore contact
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-wa-muted">
        <p>
          Messages from <b className="text-wa-text">{who}</b> will no longer reach the AI bot or this inbox. This chat, its messages and
          orders are removed from MultiBite. Their WhatsApp conversation on the phone isn't affected.
        </p>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={allAccounts} onChange={(e) => setAllAccounts(e.target.checked)} className="accent-[#00a884]" />
          Ignore on all accounts, not just {accountName}
        </label>
        <p className="text-xs">You can undo this later in the account's Settings → Ignored numbers.</p>
      </div>
    </Dialog>
  );
}
