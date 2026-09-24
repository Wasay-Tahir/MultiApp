import { useState } from 'react';
import { Check, ChefHat, ChevronDown, ClipboardList, Code2, MapPin, PackageCheck, Receipt, StickyNote, Truck, X, XCircle } from 'lucide-react';
import type { ChatDTO, OrderDTO, OrderStatus } from '../../shared/types';
import { Badge, type BadgeProps } from './ui/badge';
import { Button } from './ui/button';
import { cn, formatMoney, formatPhone, formatTime } from '@/lib/utils';

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; variant: NonNullable<BadgeProps['variant']> }> = {
  DRAFT: { label: 'Draft', variant: 'muted' },
  PENDING_CONFIRMATION: { label: 'Pending confirmation', variant: 'human' },
  SENT_TO_KITCHEN: { label: 'Sent to kitchen', variant: 'ai' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', variant: 'info' },
  COMPLETED: { label: 'Completed', variant: 'ai' },
  CANCELLED: { label: 'Cancelled', variant: 'danger' },
};

const PIPELINE: { status: OrderStatus; label: string; icon: typeof Check }[] = [
  { status: 'PENDING_CONFIRMATION', label: 'Confirm', icon: ClipboardList },
  { status: 'SENT_TO_KITCHEN', label: 'Kitchen', icon: ChefHat },
  { status: 'OUT_FOR_DELIVERY', label: 'Delivery', icon: Truck },
  { status: 'COMPLETED', label: 'Done', icon: PackageCheck },
];

const NEXT_ACTION: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  DRAFT: { to: 'PENDING_CONFIRMATION', label: 'Mark pending confirmation' },
  PENDING_CONFIRMATION: { to: 'SENT_TO_KITCHEN', label: 'Send to kitchen' },
  SENT_TO_KITCHEN: { to: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  OUT_FOR_DELIVERY: { to: 'COMPLETED', label: 'Mark delivered' },
};

interface Props {
  chat: ChatDTO;
  orders: OrderDTO[];
  onUpdateStatus: (orderId: string, status: OrderStatus, notify: boolean) => Promise<void>;
  onClose: () => void;
  className?: string;
}

export function OrderInspector({ chat, orders, onUpdateStatus, onClose, className }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const order = orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  const act = async (status: OrderStatus) => {
    if (!order) return;
    setBusy(true);
    try {
      await onUpdateStatus(order.id, status, notify);
    } finally {
      setBusy(false);
    }
  };

  const stepIndex = order ? PIPELINE.findIndex((p) => p.status === order.status) : -1;
  const next = order ? NEXT_ACTION[order.status] : undefined;
  const terminal = order && (order.status === 'COMPLETED' || order.status === 'CANCELLED');

  return (
    <aside className={cn('flex h-full flex-col border-l border-wa-border bg-wa-panel', className)}>
      <header className="flex h-[60px] shrink-0 items-center gap-3 bg-wa-surface px-4">
        <Button size="iconSm" variant="ghost" onClick={onClose} aria-label="Close order inspector">
          <X />
        </Button>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">Order Inspector</h2>
          <p className="truncate text-[11px] text-wa-muted">{chat.customerName ?? formatPhone(chat.phone)}</p>
        </div>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {!order && (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-wa-hover px-6 py-10 text-center text-sm text-wa-muted">
            <Receipt className="size-8 opacity-60" />
            No order extracted yet. When the AI bot captures items, they appear here live.
          </div>
        )}

        {order && (
          <>
            {orders.length > 1 && (
              <select
                value={order.id}
                onChange={(e) => setSelectedId(e.target.value)}
                className="h-9 w-full rounded-lg bg-wa-surface px-3 text-sm text-wa-text outline-none"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.id.slice(-6).toUpperCase()} · {ORDER_STATUS_META[o.status].label} · {formatTime(o.createdAt)}
                  </option>
                ))}
              </select>
            )}

            <div className="rounded-xl bg-wa-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-wa-muted">Order</div>
                  <div className="font-mono text-lg font-semibold">#{order.id.slice(-6).toUpperCase()}</div>
                </div>
                <Badge variant={ORDER_STATUS_META[order.status].variant}>{ORDER_STATUS_META[order.status].label}</Badge>
              </div>

              {/* Status stepper */}
              {order.status !== 'CANCELLED' && (
                <ol className="mt-4 flex items-center">
                  {PIPELINE.map((step, i) => {
                    const done = stepIndex >= i;
                    const Icon = step.icon;
                    return (
                      <li key={step.status} className="flex flex-1 items-center last:flex-none">
                        <div className="flex flex-col items-center gap-1">
                          <div
                            className={cn(
                              'flex size-8 items-center justify-center rounded-full border-2 transition-colors',
                              done ? 'border-wa-green bg-wa-green text-wa-bg' : 'border-wa-hover text-wa-muted',
                              stepIndex === i && 'ring-4 ring-wa-green/20',
                            )}
                          >
                            <Icon className="size-4" />
                          </div>
                          <span className={cn('text-[10px]', done ? 'text-wa-text' : 'text-wa-muted')}>{step.label}</span>
                        </div>
                        {i < PIPELINE.length - 1 && (
                          <div className={cn('mx-1 mb-4 h-0.5 flex-1 rounded', stepIndex > i ? 'bg-wa-green' : 'bg-wa-hover')} />
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {/* Items */}
            <div className="rounded-xl bg-wa-surface">
              <div className="border-b border-wa-border px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-wa-muted">Items</div>
              <ul className="divide-y divide-wa-border">
                {order.items.map((item, i) => (
                  <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                    <span className="mt-0.5 flex h-6 min-w-6 items-center justify-center rounded bg-wa-green/15 px-1 text-xs font-semibold text-wa-green">
                      {item.quantity}×
                    </span>
                    <div className="min-w-0 flex-1">
                      <div>{item.name}</div>
                      {item.notes && <div className="text-xs text-wa-muted">{item.notes}</div>}
                      <div className="text-[11px] text-wa-muted">{formatMoney(item.unitPrice, order.currency)} each</div>
                    </div>
                    <span className="tabular-nums">{formatMoney(item.quantity * item.unitPrice, order.currency)}</span>
                  </li>
                ))}
                {order.items.length === 0 && <li className="px-4 py-3 text-sm text-wa-muted">No items yet.</li>}
              </ul>
              <dl className="space-y-1 border-t border-wa-border px-4 py-3 text-sm">
                <div className="flex justify-between text-wa-muted">
                  <dt>Subtotal</dt>
                  <dd className="tabular-nums">{formatMoney(order.subtotal, order.currency)}</dd>
                </div>
                <div className="flex justify-between text-wa-muted">
                  <dt>Delivery fee</dt>
                  <dd className="tabular-nums">{formatMoney(order.deliveryFee, order.currency)}</dd>
                </div>
                <div className="flex justify-between pt-1 text-base font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular-nums text-wa-green">{formatMoney(order.total, order.currency)}</dd>
                </div>
              </dl>
            </div>

            {/* Delivery */}
            <div className="space-y-2 rounded-xl bg-wa-surface p-4 text-sm">
              <div className="flex gap-2.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-wa-muted" />
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-wa-muted">Delivery address</div>
                  <div className={cn(!order.deliveryAddress && 'italic text-wa-muted')}>{order.deliveryAddress ?? 'Not provided yet'}</div>
                </div>
              </div>
              {order.notes && (
                <div className="flex gap-2.5">
                  <StickyNote className="mt-0.5 size-4 shrink-0 text-wa-muted" />
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-wa-muted">Notes</div>
                    <div>{order.notes}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Raw JSON */}
            <div className="rounded-xl bg-wa-surface">
              <button onClick={() => setShowJson((v) => !v)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs text-wa-muted hover:text-wa-text">
                <Code2 className="size-4" />
                Structured JSON from AI bot
                <ChevronDown className={cn('ml-auto size-4 transition-transform', showJson && 'rotate-180')} />
              </button>
              {showJson && (
                <pre className="max-h-72 overflow-auto border-t border-wa-border px-4 py-3 font-mono text-[11px] leading-relaxed text-emerald-200/90">
                  {JSON.stringify(order.raw ?? { items: order.items, deliveryAddress: order.deliveryAddress, total: order.total, status: order.status }, null, 2)}
                </pre>
              )}
            </div>
          </>
        )}
      </div>

      {order && !terminal && (
        <footer className="space-y-2.5 border-t border-wa-border bg-wa-panel p-4">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-wa-muted">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="accent-[#00a884]" />
            Notify customer on WhatsApp
          </label>
          <div className="flex gap-2">
            {next && (
              <Button className="flex-1" onClick={() => act(next.to)} disabled={busy}>
                <Check />
                {next.label}
              </Button>
            )}
            <Button variant="danger" onClick={() => act('CANCELLED')} disabled={busy} title="Cancel order">
              <XCircle />
              {!next && 'Cancel'}
            </Button>
          </div>
        </footer>
      )}
    </aside>
  );
}
