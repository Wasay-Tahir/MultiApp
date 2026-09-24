import { useMemo, useState } from 'react';
import { ArrowLeft, Bot, FlaskConical, Headset, Loader2, MessageSquareDashed, Search } from 'lucide-react';
import type { ChatDTO, ChatFilter, InstanceDTO, OrderStatus } from '../../shared/types';
import { Avatar } from './ui/avatar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Tabs } from './ui/tabs';
import { cn, formatListTime, formatPhone } from '@/lib/utils';

const ORDER_BADGE: Partial<Record<OrderStatus, { label: string; variant: 'info' | 'human' | 'ai' | 'muted' }>> = {
  DRAFT: { label: 'Ordering', variant: 'muted' },
  PENDING_CONFIRMATION: { label: 'Awaiting confirm', variant: 'human' },
  SENT_TO_KITCHEN: { label: 'In kitchen', variant: 'ai' },
  OUT_FOR_DELIVERY: { label: 'Delivering', variant: 'info' },
};

interface Props {
  instance: InstanceDTO | null;
  chats: ChatDTO[];
  loading: boolean;
  selectedChatId: string | null;
  typing: Record<string, boolean>;
  onSelect: (id: string) => void;
  onBack?: () => void;
  onSimulate?: () => void;
  className?: string;
}

export function ChatList({ instance, chats, loading, selectedChatId, typing, onSelect, onBack, onSimulate, className }: Props) {
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [q, setQ] = useState('');

  const counts = useMemo(
    () => ({ all: chats.length, ai: chats.filter((c) => c.isAiActive).length, human: chats.filter((c) => !c.isAiActive).length }),
    [chats],
  );

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return chats.filter((c) => {
      if (filter === 'ai' && !c.isAiActive) return false;
      if (filter === 'human' && c.isAiActive) return false;
      if (!needle) return true;
      return (
        c.customerName?.toLowerCase().includes(needle) ||
        c.phone.includes(needle.replace(/\D/g, '') || '\u0000') ||
        c.lastMessagePreview?.toLowerCase().includes(needle)
      );
    });
  }, [chats, filter, q]);

  return (
    <section className={cn('flex h-full min-w-0 flex-col border-r border-wa-border bg-wa-panel', className)}>
      <header className="flex h-[60px] shrink-0 items-center gap-2 bg-wa-surface px-4">
        {onBack && (
          <Button size="iconSm" variant="ghost" onClick={onBack} className="-ml-2 md:hidden" aria-label="Back to accounts">
            <ArrowLeft />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold">{instance?.displayName ?? 'Chats'}</h1>
          {instance?.phoneNumber && <p className="truncate text-[11px] text-wa-muted">{formatPhone(instance.phoneNumber)}</p>}
        </div>
        {onSimulate && instance && (
          <Button size="sm" variant="ghost" onClick={onSimulate} title="Simulate an inbound customer message">
            <FlaskConical />
            <span className="hidden lg:inline">Simulate</span>
          </Button>
        )}
      </header>

      <div className="space-y-2.5 px-3 pb-2 pt-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-wa-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search or filter chats"
            className="h-9 w-full rounded-lg bg-wa-surface pl-10 pr-3 text-sm text-wa-text placeholder:text-wa-muted outline-none focus:ring-1 focus:ring-wa-green/50"
          />
        </div>
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'ai', label: <><Bot className="size-3.5" />AI Active</>, count: counts.ai },
            { value: 'human', label: <><Headset className="size-3.5" />Human</>, count: counts.human },
          ]}
        />
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && chats.length === 0 && (
          <div className="flex items-center justify-center py-10 text-wa-muted">
            <Loader2 className="size-5 animate-spin" />
          </div>
        )}
        {!loading && visible.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-wa-muted">
            <MessageSquareDashed className="size-8 opacity-60" />
            {instance ? (q || filter !== 'all' ? 'No chats match this filter.' : 'No conversations yet. Messages will appear here in real time.') : 'Select an account.'}
          </div>
        )}
        <ul>
          {visible.map((chat) => {
            const active = chat.id === selectedChatId;
            const ob = chat.activeOrderStatus ? ORDER_BADGE[chat.activeOrderStatus] : undefined;
            const name = chat.customerName ?? formatPhone(chat.phone);
            return (
              <li key={chat.id}>
                <button
                  onClick={() => onSelect(chat.id)}
                  className={cn('flex w-full items-center gap-3 px-3 text-left transition-colors', active ? 'bg-wa-hover' : 'hover:bg-wa-surface')}
                >
                  <Avatar name={chat.customerName} seed={chat.remoteJid} size={48}>
                    <span
                      className={cn(
                        'absolute -bottom-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full border-2 border-wa-panel',
                        chat.isAiActive ? 'bg-wa-green text-wa-bg' : 'bg-wa-warn text-wa-bg',
                      )}
                      title={chat.isAiActive ? 'AI bot active' : `Human takeover${chat.takeoverBy ? ` · ${chat.takeoverBy}` : ''}`}
                    >
                      {chat.isAiActive ? <Bot className="size-3" /> : <Headset className="size-3" />}
                    </span>
                  </Avatar>
                  <div className="min-w-0 flex-1 border-b border-wa-border py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[15px] text-wa-text">{name}</span>
                      <span className={cn('shrink-0 text-[11px]', chat.unreadCount > 0 ? 'text-wa-green' : 'text-wa-muted')}>
                        {formatListTime(chat.lastMessageAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={cn('truncate text-[13px]', typing[chat.id] ? 'text-wa-green' : 'text-wa-muted')}>
                        {typing[chat.id] ? 'AI is typing…' : chat.lastMessagePreview ?? ' '}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {ob && <Badge variant={ob.variant} size="sm">{ob.label}</Badge>}
                        {chat.unreadCount > 0 && (
                          <Badge size="count" className={cn(!chat.isAiActive && 'bg-wa-warn')}>
                            {chat.unreadCount}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
