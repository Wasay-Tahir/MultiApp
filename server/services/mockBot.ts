import type { AiChatRequest, AiChatResponse, AiOrderPayload, OrderItem } from '../../shared/types.js';

/**
 * Local stand-in for the existing AI chat bot, used when AI_BOT_URL is not configured.
 * Intentionally simple keyword logic — enough to exercise the full ordering flow end-to-end.
 */

interface MenuEntry {
  name: string;
  price: number;
  keywords: string[];
}

const MENU: MenuEntry[] = [
  { name: 'Margherita Pizza', price: 12, keywords: ['margherita', 'margarita', 'cheese pizza'] },
  { name: 'Pepperoni Pizza', price: 14, keywords: ['pepperoni'] },
  { name: 'Chicken Burger', price: 10, keywords: ['burger', 'burgers'] },
  { name: 'Fries', price: 4, keywords: ['fries', 'chips'] },
  { name: 'Caesar Salad', price: 9, keywords: ['salad', 'caesar'] },
  { name: 'Coke', price: 2.5, keywords: ['coke', 'cola', 'soda', 'cokes'] },
  { name: 'Water', price: 1.5, keywords: ['water'] },
  { name: 'Tiramisu', price: 6, keywords: ['tiramisu', 'dessert'] },
];
const GENERIC_PIZZA: MenuEntry = { name: 'Margherita Pizza', price: 12, keywords: ['pizza', 'pizzas'] };
const DELIVERY_FEE = 2.99;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function menuText(restaurant: string): string {
  const lines = MENU.map((m) => `• ${m.name} — $${m.price.toFixed(2)}`).join('\n');
  return `Welcome to *${restaurant}*! 🍽️ Here's our menu:\n${lines}\n\nJust tell me what you'd like, e.g. "2 pepperoni pizzas and a coke".`;
}

function parseItems(text: string): OrderItem[] {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')} `;
  const found = new Map<string, OrderItem>();
  const entries = [...MENU];
  // Only fall back to the generic pizza if no specific pizza was named.
  if (!/margherita|margarita|pepperoni|cheese pizza/.test(lower)) entries.push(GENERIC_PIZZA);

  for (const entry of entries) {
    for (const kw of entry.keywords) {
      const re = new RegExp(`(?:(\\d+|${Object.keys(NUMBER_WORDS).join('|')})\\s+(?:\\w+\\s+)?)?${kw}\\b`, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(lower))) {
        const qtyToken = m[1];
        const qty = qtyToken ? (Number(qtyToken) || NUMBER_WORDS[qtyToken] || 1) : 1;
        const prev = found.get(entry.name);
        if (prev) prev.quantity = Math.max(prev.quantity, qty);
        else found.set(entry.name, { name: entry.name, quantity: qty, unitPrice: entry.price });
      }
    }
  }
  return [...found.values()];
}

function mergeItems(base: OrderItem[], extra: OrderItem[]): OrderItem[] {
  const map = new Map(base.map((i) => [i.name, { ...i }]));
  for (const i of extra) {
    const prev = map.get(i.name);
    if (prev) prev.quantity += i.quantity;
    else map.set(i.name, { ...i });
  }
  return [...map.values()];
}

function looksLikeAddress(text: string): boolean {
  return (
    /\b(address|deliver(y)? to|street|st\.?|road|rd\.?|avenue|ave\.?|lane|apt|apartment|flat|block|house|sector|floor)\b/i.test(text) ||
    /^\s*\d+\s+\w+/.test(text)
  );
}

function summary(items: OrderItem[], address: string | null): string {
  const subtotal = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const lines = items.map((i) => `• ${i.quantity}× ${i.name} — $${(i.quantity * i.unitPrice).toFixed(2)}`).join('\n');
  return (
    `Here's your order:\n${lines}\n\nSubtotal: $${subtotal.toFixed(2)}\nDelivery: $${DELIVERY_FEE.toFixed(2)}\n*Total: $${(subtotal + DELIVERY_FEE).toFixed(2)}*` +
    (address ? `\n📍 ${address}` : '')
  );
}

function build(items: OrderItem[], address: string | null, status: AiOrderPayload['status']): AiOrderPayload {
  const subtotal = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  return {
    items,
    deliveryAddress: address,
    currency: 'USD',
    deliveryFee: DELIVERY_FEE,
    total: Math.round((subtotal + DELIVERY_FEE) * 100) / 100,
    status,
  };
}

export async function mockAiBot(req: AiChatRequest): Promise<AiChatResponse> {
  await new Promise((r) => setTimeout(r, 600 + Math.random() * 600)); // "thinking"
  const text = req.message.text.trim();
  const lower = text.toLowerCase();
  const name = req.customer.name?.split(' ')[0] ?? 'there';
  const current = req.currentOrder;
  const open = current && ['DRAFT', 'PENDING_CONFIRMATION'].includes(current.status) ? current : null;

  if (/\b(human|agent|manager|person|complain|complaint|refund)\b/.test(lower)) {
    return { reply: `No problem ${name}, I'm connecting you with a member of our team now. 🙋`, handoff: true };
  }

  if (open && /\b(cancel|nevermind|never mind)\b/.test(lower)) {
    return { reply: 'Your order has been cancelled. Let me know if you want anything else!', order: { ...build(open.items, open.deliveryAddress, 'CANCELLED') } };
  }

  if (open?.status === 'PENDING_CONFIRMATION' && /\b(yes|yep|yeah|confirm|confirmed|correct|ok|okay|sure|go ahead)\b/.test(lower)) {
    return {
      reply: `Perfect! ✅ Your order has been sent to the kitchen. Estimated delivery: 35–45 minutes. Thanks ${name}!`,
      order: build(open.items, open.deliveryAddress, 'SENT_TO_KITCHEN'),
    };
  }

  const newItems = parseItems(text);
  if (newItems.length) {
    const items = mergeItems(open?.items ?? [], newItems);
    const address = open?.deliveryAddress ?? null;
    if (!address) {
      return {
        reply: `Got it! 📝\n${summary(items, null)}\n\nWhat's the delivery address?`,
        order: build(items, null, 'DRAFT'),
      };
    }
    return {
      reply: `${summary(items, address)}\n\nShall I confirm this order? (yes / no)`,
      order: build(items, address, 'PENDING_CONFIRMATION'),
    };
  }

  if (open && !open.deliveryAddress && (looksLikeAddress(text) || text.length > 12)) {
    const address = text.replace(/^(my )?(delivery )?address( is)?:?\s*/i, '').replace(/^deliver(y)? to:?\s*/i, '');
    return {
      reply: `${summary(open.items, address)}\n\nShall I confirm this order? (yes / no)`,
      order: build(open.items, address, 'PENDING_CONFIRMATION'),
    };
  }

  if (current && ['SENT_TO_KITCHEN', 'OUT_FOR_DELIVERY'].includes(current.status)) {
    return { reply: `Your order is ${current.status === 'SENT_TO_KITCHEN' ? 'being prepared 👨‍🍳' : 'on its way 🛵'}. Anything else I can help with?` };
  }

  if (open?.status === 'PENDING_CONFIRMATION' && /\b(no|nope|change)\b/.test(lower)) {
    return { reply: 'Sure — tell me what you would like to change, or add more items.' };
  }

  return { reply: menuText(req.restaurantName) };
}
