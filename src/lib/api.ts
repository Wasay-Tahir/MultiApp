import type {
  AiMode,
  AuthUserDTO,
  IgnoredContactDTO,
  ChatDTO,
  ChatFilter,
  InstanceDTO,
  MessageDTO,
  MetaDTO,
  OrderDTO,
  OrderStatus,
  QrCodePayload,
  SimulateRequest,
} from '../../shared/types';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // The session lives in an httpOnly cookie, sent automatically on same-origin requests.
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? res.statusText);
  return data as T;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  login: (email: string, password: string) =>
    request<{ user: AuthUserDTO }>('/auth/login', { method: 'POST', body: json({ email, password }) }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: AuthUserDTO }>('/auth/me'),

  meta: () => request<MetaDTO>('/meta'),
  instances: () => request<InstanceDTO[]>('/instances'),
  createInstance: (instanceName: string, displayName: string) =>
    request<{ instance: InstanceDTO; qr: Omit<QrCodePayload, 'instanceId' | 'instanceName'> | null }>('/instances', {
      method: 'POST',
      body: json({ instanceName, displayName }),
    }),
  deleteInstance: (id: string) => request<{ removed: true; warning: string | null }>(`/instances/${id}`, { method: 'DELETE' }),
  qr: (id: string) => request<QrCodePayload>(`/instances/${id}/qr`),
  refreshInstance: (id: string) => request<{ status: string }>(`/instances/${id}/refresh`, { method: 'POST' }),
  logoutInstance: (id: string) => request<{ status: string }>(`/instances/${id}/logout`, { method: 'POST' }),
  updateInstanceSettings: (id: string, settings: { aiMode?: AiMode; autoTakeoverOnPhoneReply?: boolean; dailySendLimit?: number }) =>
    request<InstanceDTO>(`/instances/${id}/settings`, { method: 'PATCH', body: json(settings) }),
  ignored: (instanceId: string) => request<IgnoredContactDTO[]>(`/instances/${instanceId}/ignored`),
  addIgnored: (instanceId: string, phone: string, label: string, allAccounts: boolean) =>
    request<{ entry: IgnoredContactDTO; removedChats: number }>(`/instances/${instanceId}/ignored`, {
      method: 'POST',
      body: json({ phone, label: label || undefined, allAccounts }),
    }),
  ignoreChat: (chatId: string, allAccounts: boolean) =>
    request<{ entry: IgnoredContactDTO; removedChats: number }>(`/chats/${chatId}/ignore`, { method: 'POST', body: json({ allAccounts }) }),
  removeIgnored: (id: string) => request<void>(`/ignored/${id}`, { method: 'DELETE' }),

  chats: (instanceId: string, filter: ChatFilter = 'all', q = '') =>
    request<ChatDTO[]>(`/instances/${instanceId}/chats?filter=${filter}&q=${encodeURIComponent(q)}`),
  messages: (chatId: string) => request<MessageDTO[]>(`/chats/${chatId}/messages?limit=200`),
  sendMessage: (chatId: string, text: string) =>
    request<MessageDTO>(`/chats/${chatId}/messages`, { method: 'POST', body: json({ text }) }),
  setAi: (chatId: string, isAiActive: boolean) =>
    request<ChatDTO>(`/chats/${chatId}/ai`, { method: 'PATCH', body: json({ isAiActive }) }),
  markRead: (chatId: string) => request<{ ok: true }>(`/chats/${chatId}/read`, { method: 'POST' }),
  orders: (chatId: string) => request<OrderDTO[]>(`/chats/${chatId}/orders`),
  updateOrder: (orderId: string, status: OrderStatus, notifyCustomer: boolean) =>
    request<OrderDTO>(`/orders/${orderId}`, { method: 'PATCH', body: json({ status, notifyCustomer }) }),

  simulate: (req: SimulateRequest) => request<{ accepted: true }>('/dev/simulate', { method: 'POST', body: json(req) }),
};
