import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, RefreshCw, Smartphone } from 'lucide-react';
import type { InstanceDTO, QrCodePayload } from '../../shared/types';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';

interface Props {
  instance: InstanceDTO | null;
  qr: QrCodePayload | undefined;
  demoMode: boolean;
  onFetch: (instanceId: string) => Promise<unknown>;
  onRefreshStatus: (instance: InstanceDTO) => Promise<void>;
  onLogout: (instance: InstanceDTO) => void;
  onDelete: (instance: InstanceDTO) => void;
  onClose: () => void;
}

/** Pairing modal: shows the Evolution API QR code (live-refreshed via QRCODE_UPDATED) until the session is open. */
export function QrModal({ instance, qr, demoMode, onFetch, onRefreshStatus, onLogout, onDelete, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const open = Boolean(instance);

  useEffect(() => {
    if (!instance || instance.status === 'open' || demoMode) return;
    setLoading(true);
    void onFetch(instance.id).finally(() => setLoading(false));
    // Evolution QR codes expire ~every 40s; QRCODE_UPDATED webhooks refresh them, this is a fallback.
    const t = setInterval(() => void onFetch(instance.id), 45_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance?.id, instance?.status, demoMode]);

  if (!instance) return null;
  const connected = instance.status === 'open';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={connected ? `${instance.displayName} is connected` : `Pair ${instance.displayName}`}
      description={`Evolution instance: ${instance.instanceName}`}
      footer={
        <>
          <Button variant="danger" size="sm" onClick={() => onDelete(instance)} className="mr-auto">
            Remove account
          </Button>
          {connected ? (
            <Button variant="warn" size="sm" onClick={() => onLogout(instance)}>
              <LogOut />
              Unpair
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => onRefreshStatus(instance)}>
              <RefreshCw />
              Check status
            </Button>
          )}
          <Button size="sm" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      {connected ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 className="size-14 text-wa-green" />
          <p className="text-sm text-wa-muted">WhatsApp session is open and receiving messages.</p>
        </div>
      ) : demoMode ? (
        <div className="py-6 text-center text-sm text-wa-muted">
          Demo mode — set <code className="rounded bg-wa-surface px-1 text-wa-text">EVO_API_URL</code> and{' '}
          <code className="rounded bg-wa-surface px-1 text-wa-text">EVO_GLOBAL_KEY</code> to pair real WhatsApp numbers.
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4">
          <div className="flex size-64 items-center justify-center rounded-xl bg-white p-3">
            {qr?.base64 ? (
              <img src={qr.base64.startsWith('data:') ? qr.base64 : `data:image/png;base64,${qr.base64}`} alt="WhatsApp pairing QR code" className="size-full" />
            ) : loading ? (
              <Loader2 className="size-8 animate-spin text-wa-greenDark" />
            ) : (
              <span className="px-4 text-center text-sm text-gray-500">QR not available yet — click “Check status” or wait for Evolution.</span>
            )}
          </div>
          {qr?.pairingCode && (
            <div className="text-center">
              <div className="text-xs text-wa-muted">Or enter pairing code</div>
              <div className="font-mono text-2xl tracking-[0.3em] text-wa-green">{qr.pairingCode}</div>
            </div>
          )}
          <ol className="w-full space-y-1 text-[13px] text-wa-muted">
            <li className="flex gap-2"><Smartphone className="size-4 shrink-0" />1. Open WhatsApp (Business) on the restaurant phone</li>
            <li className="pl-6">2. Settings → Linked devices → Link a device</li>
            <li className="pl-6">3. Scan this code — it refreshes automatically</li>
          </ol>
        </div>
      )}
    </Dialog>
  );
}
