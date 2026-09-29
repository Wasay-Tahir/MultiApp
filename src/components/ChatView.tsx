import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bot, BotOff, Headset, Info, Loader2, MoreVertical, Receipt, SendHorizontal, UserX } from 'lucide-react';
import type { AiMode, ChatDTO, MessageDTO, OrderDTO } from '../../shared/types';
import { DropdownMenu } from './ui/dropdown';
import { Avatar } from './ui/avatar';
import { Button } from './ui/button';
import { TakeoverToggle } from './TakeoverToggle';
import { MessageBubble } from './MessageBubble';
import { cn, formatDay, formatPhone } from '@/lib/utils';

interface Props {
  chat: ChatDTO;
  messages: MessageDTO[];
  orders: OrderDTO[];
  loading: boolean;
  typing: boolean;
  agentName: string;
  accountAiMode: AiMode;
  aiEnabled: boolean;
  canIgnore: boolean;
  onIgnore: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onToggleAi: (isAiActive: boolean) => void;
  onSend: (text: string) => Promise<void>;
  onBack: () => void;
  className?: string;
}

export function ChatView({ chat, messages, orders, loading, typing, agentName, accountAiMode, aiEnabled, canIgnore, onIgnore, inspectorOpen, onToggleInspector, onToggleAi, onSend, onBack, className }: Props) {
  const [draft, setDraft] = useState('');
  const aiOff = !aiEnabled || accountAiMode === 'OFF';
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  // Only attach an order card to the latest message referencing each order.
  const cardFor = useMemo(() => {
    const seen = new Set<string>();
    const map = new Map<string, OrderDTO>();
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.orderId && !seen.has(m.orderId) && orderById.has(m.orderId)) {
        seen.add(m.orderId);
        map.set(m.id, orderById.get(m.orderId)!);
      }
    }
    return map;
  }, [messages, orderById]);

  useEffect(() => {
    setDraft('');
    stickToBottom.current = true;
  }, [chat.id]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typing, chat.id]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const submit = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    stickToBottom.current = true;
    try {
      await onSend(text);
      setDraft('');
      inputRef.current?.focus();
    } catch {
      /* toast already shown; keep draft */
    } finally {
      setSending(false);
    }
  };

  const name = chat.customerName ?? formatPhone(chat.phone);
  const activeOrder = orders[0];

  return (
    <section className={cn('flex h-full min-w-0 flex-col bg-wa-bg', className)}>
      {/* Header */}
      <header className="flex h-[60px] shrink-0 items-center gap-3 border-l border-wa-border bg-wa-surface px-3 md:px-4">
        <Button size="iconSm" variant="ghost" onClick={onBack} className="-ml-1 lg:hidden" aria-label="Back to chats">
          <ArrowLeft />
        </Button>
        <Avatar name={chat.customerName} seed={chat.remoteJid} size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">{name}</div>
          <div className="truncate text-[12px] text-wa-muted">
            {typing ? (
              <span className="text-wa-green">AI bot is typing…</span>
            ) : chat.isAiActive ? (
              <>
                +{chat.phone}
                {chat.contactType === 'EXISTING' && <span className="text-wa-muted/80"> · existing contact</span>}
              </>
            ) : (
              <span className="text-wa-warn">
                Human takeover
                {chat.takeoverBy === 'Auto' ? ' · existing contact' : chat.takeoverBy === 'Phone' ? ' · replied from phone' : chat.takeoverBy ? ` · ${chat.takeoverBy}` : ''}
              </span>
            )}
          </div>
        </div>
        {aiOff ? (
          <span
            className="flex items-center gap-1.5 rounded-full bg-wa-warn/15 px-3 py-1.5 text-[12.5px] font-medium text-wa-warn"
            title={aiEnabled ? 'The AI bot is switched off for this account in its settings' : 'The AI ordering bot is temporarily disabled for every account'}
          >
            <BotOff className="size-4" />
            <span className="hidden sm:inline">{aiEnabled ? 'AI off for this account' : 'AI bot disabled'}</span>
          </span>
        ) : (
          <TakeoverToggle isAiActive={chat.isAiActive} onChange={onToggleAi} />
        )}
        <Button
          size="icon"
          variant={inspectorOpen ? 'secondary' : 'ghost'}
          onClick={onToggleInspector}
          title="Order inspector"
          className="relative"
          aria-pressed={inspectorOpen}
        >
          <Receipt />
          {activeOrder && !['COMPLETED', 'CANCELLED'].includes(activeOrder.status) && (
            <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-wa-green" />
          )}
        </Button>
        {canIgnore && (
          <DropdownMenu
            label="Chat actions"
            items={[{ label: 'Ignore this contact', icon: <UserX />, onSelect: onIgnore, tone: 'danger' }]}
            trigger={({ open, toggle, ref }) => (
              <Button ref={ref} size="icon" variant="ghost" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label="Chat actions" title="Chat actions">
                <MoreVertical />
              </Button>
            )}
          />
        )}
      </header>

      {/* Messages */}
      <div ref={scrollRef} onScroll={onScroll} className="chat-canvas flex-1 overflow-y-auto px-3 py-3 md:px-[6%]">
        {loading && (
          <div className="flex justify-center py-8 text-wa-muted">
            <Loader2 className="size-5 animate-spin" />
          </div>
        )}
        <div className="mx-auto mb-3 mt-1 flex max-w-md items-start gap-2 rounded-lg bg-[#182229] px-3 py-2 text-center text-[12px] text-wa-warn/90">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Conversation on WhatsApp via MultiBite. Voice notes are transcribed automatically; the AI bot replies while{' '}
            <b>AI Bot Active</b> is on.
          </span>
        </div>
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
          const grouped =
            !newDay && !!prev && prev.sender === m.sender && prev.direction === m.direction && m.sender !== 'SYSTEM' &&
            new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
          return (
            <Fragment key={m.id}>
              {newDay && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-lg bg-wa-surface px-3 py-1 text-[12px] uppercase tracking-wide text-wa-muted shadow">
                    {formatDay(m.createdAt)}
                  </span>
                </div>
              )}
              <MessageBubble message={m} grouped={grouped} order={cardFor.get(m.id)} onOpenOrder={() => !inspectorOpen && onToggleInspector()} />
            </Fragment>
          );
        })}
        {typing && (
          <div className="mt-2.5 flex justify-end">
            <div className="flex items-center gap-2 rounded-lg rounded-tr-none bg-wa-bubbleOut px-3 py-2.5">
              <Bot className="size-3.5 text-wa-green" />
              <span className="flex gap-1">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="size-1.5 animate-blink rounded-full bg-wa-text" style={{ animationDelay: `${i * 0.2}s` }} />
                ))}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Composer */}
      <footer className="shrink-0 bg-wa-surface px-3 pb-3 pt-2">
        <div
          className={cn(
            'mb-2 flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12px]',
            chat.isAiActive && !aiOff ? 'bg-wa-green/10 text-wa-green' : 'bg-wa-warn/10 text-wa-warn',
          )}
        >
          {aiOff ? (
            <>
              <BotOff className="size-4 shrink-0" />
              <span className="flex-1">
                {aiEnabled ? 'The AI bot is off for this account' : 'The AI ordering bot is temporarily disabled'} — you're replying as <b>{agentName}</b>.
              </span>
            </>
          ) : chat.isAiActive ? (
            <>
              <Bot className="size-4 shrink-0" />
              <span className="flex-1">The AI bot is handling this chat. Sending a message switches it to <b>Human Takeover</b>.</span>
            </>
          ) : (
            <>
              <Headset className="size-4 shrink-0" />
              <span className="flex-1">
                You're in control as <b>{agentName}</b> — the AI bot is paused for this customer.
              </span>
              <button onClick={() => onToggleAi(true)} className="shrink-0 font-semibold underline-offset-2 hover:underline">
                Resume AI
              </button>
            </>
          )}
        </div>
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            rows={1}
            placeholder="Type a message"
            className="max-h-36 min-h-[42px] flex-1 resize-none rounded-lg bg-wa-hover px-4 py-2.5 text-[15px] text-wa-text placeholder:text-wa-muted outline-none [field-sizing:content]"
          />
          <Button
            size="icon"
            onClick={() => void submit()}
            disabled={!draft.trim() || sending}
            className="size-[42px] rounded-full"
            aria-label="Send message"
          >
            {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          </Button>
        </div>
      </footer>
    </section>
  );
}
