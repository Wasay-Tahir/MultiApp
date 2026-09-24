import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { Input, Label } from './ui/input';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreate: (instanceName: string, displayName: string) => Promise<void>;
  demoMode?: boolean;
}

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function AddInstanceModal({ open, onClose, onCreate, demoMode }: Props) {
  const [displayName, setDisplayName] = useState('');
  const [instanceName, setInstanceName] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setDisplayName('');
    setInstanceName('');
    setTouched(false);
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !instanceName) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(instanceName, displayName.trim());
      reset();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Add restaurant WhatsApp account"
      description="Creates a new Evolution API instance and configures its webhook."
    >
      <form onSubmit={submit} className="space-y-4">
        {demoMode && (
          <p className="rounded-lg bg-wa-warn/10 px-3 py-2 text-[13px] text-wa-warn">
            Demo mode: no Evolution API is configured, so this creates a simulated account with no QR code. Set{' '}
            <code>EVO_API_URL</code> and <code>EVO_GLOBAL_KEY</code> in <code>.env</code> and restart the server to pair real numbers.
          </p>
        )}
        <div>
          <Label htmlFor="displayName">Restaurant name</Label>
          <Input
            id="displayName"
            autoFocus
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              if (!touched) setInstanceName(slugify(e.target.value));
            }}
            placeholder="e.g. Bella Napoli Downtown"
            maxLength={60}
          />
        </div>
        <div>
          <Label htmlFor="instanceName">Instance name</Label>
          <Input
            id="instanceName"
            value={instanceName}
            onChange={(e) => {
              setTouched(true);
              setInstanceName(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''));
            }}
            placeholder="bella-napoli-downtown"
            className="font-mono"
            maxLength={40}
          />
          <p className="mt-1 text-[11px] text-wa-muted">Unique ID in Evolution API. Letters, numbers, dashes and underscores.</p>
        </div>
        {error && <p className="rounded-lg bg-wa-danger/10 px-3 py-2 text-sm text-wa-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !displayName.trim() || instanceName.length < 2}>
            {busy && <Loader2 className="animate-spin" />}
            Create &amp; pair
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
