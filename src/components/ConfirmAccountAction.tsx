import { useState } from 'react';
import { Loader2, LogOut, Trash2 } from 'lucide-react';
import type { InstanceDTO } from '../../shared/types';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';

export type AccountAction = { kind: 'unpair' | 'remove'; instance: InstanceDTO };

interface Props {
  action: AccountAction | null;
  onCancel: () => void;
  onConfirm: (action: AccountAction) => Promise<void>;
}

/** Confirmation for unpairing (WhatsApp logout) or permanently removing an account. */
export function ConfirmAccountAction({ action, onCancel, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  if (!action) return null;
  const { kind, instance } = action;
  const isRemove = kind === 'remove';
  const canConfirm = !isRemove || typed.trim() === instance.instanceName;

  const close = () => {
    if (busy) return;
    setTyped('');
    onCancel();
  };

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(action);
      setTyped('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      title={isRemove ? `Remove ${instance.displayName}?` : `Unpair ${instance.displayName}?`}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant={isRemove ? 'danger' : 'warn'} onClick={() => void confirm()} disabled={busy || !canConfirm}>
            {busy ? <Loader2 className="animate-spin" /> : isRemove ? <Trash2 /> : <LogOut />}
            {isRemove ? 'Remove account' : 'Unpair'}
          </Button>
        </>
      }
    >
      {isRemove ? (
        <div className="space-y-3 text-sm text-wa-muted">
          <p>
            This logs the number out of WhatsApp, deletes the <span className="font-mono text-wa-text">{instance.instanceName}</span> instance
            from Evolution API, and <b className="text-wa-danger">permanently deletes all its chats, messages and orders</b> from MultiBite.
          </p>
          <div>
            <Label htmlFor="confirm-name">
              Type <span className="font-mono normal-case text-wa-text">{instance.instanceName}</span> to confirm
            </Label>
            <Input
              id="confirm-name"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && canConfirm && void confirm()}
              className="font-mono"
              autoComplete="off"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2 text-sm text-wa-muted">
          <p>
            This logs the number out of WhatsApp. Customers' messages will stop arriving until you pair it again by scanning a new QR
            code.
          </p>
          <p>The account, its chat history and orders stay in MultiBite.</p>
        </div>
      )}
    </Dialog>
  );
}
