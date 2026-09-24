import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthUserDTO, ChatDTO, HumanAlert, InstanceDTO, MessageDTO, MetaDTO, OrderDTO, QrCodePayload } from '../../shared/types';
import { api, ApiError } from '@/lib/api';
import { createSocket, type MultiBiteSocket } from '@/lib/socket';
import { playChime, showDesktopNotification } from '@/lib/alerts';

export interface Toast {
  id: string;
  title: string;
  body?: string;
  tone: 'info' | 'warn' | 'error' | 'success';
  action?: { label: string; onClick: () => void };
}

const SOUND_KEY = 'multibite.sound';

function readLocal(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...list, item];
  const next = list.slice();
  next[idx] = item;
  return next;
}

const byRecent = (a: ChatDTO, b: ChatDTO) => b.lastMessageAt.localeCompare(a.lastMessageAt);

export function useMultiBite(enabled: boolean, user: AuthUserDTO) {
  const [meta, setMeta] = useState<MetaDTO | null>(null);
  const [connected, setConnected] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [instances, setInstances] = useState<InstanceDTO[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  const [qr, setQr] = useState<Record<string, QrCodePayload>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [soundOn, setSoundOnState] = useState(() => readLocal(SOUND_KEY, '1') === '1');

  const selInstRef = useRef(selectedInstanceId);
  const selChatRef = useRef(selectedChatId);
  const soundRef = useRef(soundOn);
  const socketRef = useRef<MultiBiteSocket | null>(null);
  selInstRef.current = selectedInstanceId;
  selChatRef.current = selectedChatId;
  soundRef.current = soundOn;

  const setSoundOn = (v: boolean) => {
    setSoundOnState(v);
    writeLocal(SOUND_KEY, v ? '1' : '0');
  };

  // ─── Toasts ─────────────────────────────────────────────────────────
  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const pushToast = useCallback(
    (t: Omit<Toast, 'id'>, ttl = 6000) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((list) => [...list.slice(-3), { ...t, id }]);
      if (ttl) setTimeout(() => dismissToast(id), ttl);
    },
    [dismissToast],
  );
  const reportError = useCallback(
    (err: unknown, title = 'Something went wrong') => {
      if (err instanceof ApiError && err.status === 401) setAuthError(true);
      pushToast({ title, body: (err as Error).message, tone: 'error' });
    },
    [pushToast],
  );

  // ─── Bootstrap ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const [m, list] = await Promise.all([api.meta(), api.instances()]);
        if (cancelled) return;
        setMeta(m);
        setInstances(list);
        setSelectedInstanceId((cur) => cur ?? list.find((i) => i.status === 'open')?.id ?? list[0]?.id ?? null);
      } catch (err) {
        reportError(err, 'Could not load dashboard');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, reportError]);

  // ─── Chats for selected instance ────────────────────────────────────
  const reloadChats = useCallback(async () => {
    const id = selInstRef.current;
    if (!id) return setChats([]);
    setChatsLoading(true);
    try {
      const list = await api.chats(id);
      if (selInstRef.current === id) setChats(list.sort(byRecent));
    } catch (err) {
      reportError(err, 'Could not load chats');
    } finally {
      setChatsLoading(false);
    }
  }, [reportError]);

  useEffect(() => {
    if (!enabled) return;
    setChats([]);
    void reloadChats();
  }, [enabled, selectedInstanceId, reloadChats]);

  // ─── Messages + orders for selected chat ────────────────────────────
  useEffect(() => {
    if (!enabled || !selectedChatId) {
      setMessages([]);
      setOrders([]);
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setMessages([]);
    setOrders([]);
    Promise.all([api.messages(selectedChatId), api.orders(selectedChatId)])
      .then(([msgs, ords]) => {
        if (cancelled) return;
        setMessages(msgs);
        setOrders(ords);
      })
      .catch((err) => reportError(err, 'Could not load conversation'))
      .finally(() => !cancelled && setMessagesLoading(false));
    api.markRead(selectedChatId).catch(() => undefined);
    socketRef.current?.emit('chat:focus', { chatId: selectedChatId });
    return () => {
      cancelled = true;
    };
  }, [enabled, selectedChatId, reportError]);

  // ─── Socket.io live stream ──────────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    const socket = createSocket();
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      // Resync after reconnect in case events were missed.
      api.instances().then(setInstances).catch(() => undefined);
      void reloadChats();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      setConnected(false);
      if (err.message === 'unauthorized') setAuthError(true);
    });

    socket.on('instance:update', (inst) => {
      setInstances((list) => upsertById(list, inst));
      if (inst.status === 'open') setQr((q) => {
        if (!q[inst.id]) return q;
        const { [inst.id]: _removed, ...rest } = q;
        return rest;
      });
    });
    socket.on('instance:removed', ({ id }) => {
      setInstances((list) => list.filter((i) => i.id !== id));
      if (selInstRef.current === id) {
        setSelectedInstanceId(null);
        setSelectedChatId(null);
      }
    });
    socket.on('instance:qr', (payload) => setQr((q) => ({ ...q, [payload.instanceId]: payload })));

    socket.on('chat:upsert', (chat) => {
      if (chat.instanceId !== selInstRef.current) return;
      setChats((list) => upsertById(list, chat).sort(byRecent));
    });
    socket.on('chat:removed', ({ id }) => {
      setChats((list) => list.filter((c) => c.id !== id));
      if (selChatRef.current === id) setSelectedChatId(null);
    });
    socket.on('chat:message', (msg) => {
      if (msg.chatId !== selChatRef.current) return;
      setMessages((list) => (list.some((m) => m.id === msg.id) ? list : [...list, msg]));
      if (msg.direction === 'INBOUND' && document.visibilityState === 'visible') {
        api.markRead(msg.chatId).catch(() => undefined);
      }
    });
    socket.on('message:update', (msg) => {
      if (msg.chatId !== selChatRef.current) return;
      setMessages((list) => list.map((m) => (m.id === msg.id ? msg : m)));
    });
    socket.on('order:update', (order) => {
      if (order.chatId !== selChatRef.current) return;
      setOrders((list) => upsertById(list, order).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    });
    socket.on('call:incoming', (call) => {
      const who = call.callerName ?? `+${call.phone}`;
      if (soundRef.current) playChime();
      showDesktopNotification(`📞 ${who} is calling`, call.instanceName);
      pushToast(
        {
          title: `📞 ${who} is calling`,
          body: `${call.instanceName} — answer on the restaurant phone`,
          tone: 'warn',
          action: { label: 'Open chat', onClick: () => { setSelectedInstanceId(call.instanceId); setSelectedChatId(call.chatId); } },
        },
        20000,
      );
    });
    socket.on('instance:alert', (a) => {
      pushToast({ title: a.title, body: a.detail, tone: a.severity === 'critical' ? 'error' : 'warn' }, 0);
    });
    socket.on('ai:typing', ({ chatId, typing: t }) => setTyping((m) => ({ ...m, [chatId]: t })));

    socket.on('alert:human', (alert: HumanAlert) => {
      const who = alert.chat.customerName ?? `+${alert.chat.phone}`;
      const text = alert.message.transcript ?? alert.message.text ?? 'New message';
      const title =
        alert.reason === 'BOT_HANDOFF'
          ? `🙋 ${who} needs a human`
          : alert.reason === 'BOT_ERROR'
            ? `⚠️ AI could not answer ${who}`
            : `💬 ${who} · ${alert.instanceName}`;
      const open = () => {
        setSelectedInstanceId(alert.chat.instanceId);
        setSelectedChatId(alert.chat.id);
      };
      if (soundRef.current) playChime();
      showDesktopNotification(title, text, open);
      const isViewing = selChatRef.current === alert.chat.id && document.visibilityState === 'visible';
      if (!isViewing) {
        pushToast({ title, body: text, tone: alert.reason === 'BOT_ERROR' ? 'error' : 'warn', action: { label: 'Open chat', onClick: open } }, 9000);
      }
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, pushToast, reloadChats]);

  // ─── Actions ────────────────────────────────────────────────────────
  const selectInstance = useCallback((id: string) => {
    setSelectedInstanceId(id);
    setSelectedChatId(null);
  }, []);

  const toggleAi = useCallback(
    async (chatId: string, isAiActive: boolean) => {
      // Optimistic update
      setChats((list) => list.map((c) => (c.id === chatId ? { ...c, isAiActive } : c)));
      try {
        const chat = await api.setAi(chatId, isAiActive);
        setChats((list) => upsertById(list, chat).sort(byRecent));
      } catch (err) {
        setChats((list) => list.map((c) => (c.id === chatId ? { ...c, isAiActive: !isAiActive } : c)));
        reportError(err, 'Could not change takeover state');
      }
    },
    [reportError],
  );

  const sendMessage = useCallback(
    async (chatId: string, text: string) => {
      try {
        const msg = await api.sendMessage(chatId, text);
        setMessages((list) => (list.some((m) => m.id === msg.id) ? list.map((m) => (m.id === msg.id ? msg : m)) : [...list, msg]));
        if (msg.status === 'FAILED') pushToast({ title: 'Message failed to send', body: msg.error ?? undefined, tone: 'error' });
      } catch (err) {
        reportError(err, 'Could not send message');
        throw err;
      }
    },
    [pushToast, reportError],
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderDTO['status'], notify: boolean) => {
      try {
        const o = await api.updateOrder(orderId, status, notify);
        setOrders((list) => upsertById(list, o));
        pushToast({ title: `Order → ${status.replace(/_/g, ' ').toLowerCase()}`, tone: 'success' }, 3000);
      } catch (err) {
        reportError(err, 'Could not update order');
      }
    },
    [pushToast, reportError],
  );

  const fetchQr = useCallback(
    async (instanceId: string) => {
      try {
        const payload = await api.qr(instanceId);
        setQr((q) => ({ ...q, [instanceId]: payload }));
        return payload;
      } catch (err) {
        reportError(err, 'Could not fetch QR code');
        return null;
      }
    },
    [reportError],
  );

  const selectedInstance = useMemo(() => instances.find((i) => i.id === selectedInstanceId) ?? null, [instances, selectedInstanceId]);
  const selectedChat = useMemo(() => chats.find((c) => c.id === selectedChatId) ?? null, [chats, selectedChatId]);

  return {
    meta,
    connected,
    authError,
    instances,
    selectedInstance,
    selectInstance,
    chats,
    chatsLoading,
    selectedChat,
    setSelectedChatId,
    messages,
    messagesLoading,
    orders,
    typing,
    qr,
    setQr,
    toasts,
    pushToast,
    dismissToast,
    reportError,
    user,
    agentName: user.name,
    canManageAccounts: user.role === 'ADMIN',
    soundOn,
    setSoundOn,
    toggleAi,
    sendMessage,
    updateOrderStatus,
    fetchQr,
    reloadChats,
    setInstances,
  };
}

export type MultiBiteState = ReturnType<typeof useMultiBite>;
