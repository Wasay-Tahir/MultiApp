/**
 * Seeds dev login users plus demo restaurants, conversations and orders.
 *   npm run db:seed            (users are always synced; demo data only when the DB has no accounts)
 *   npm run db:seed -- --reset (wipes and reseeds demo data)
 *
 * Dev users come from DEV_ADMIN_* / DEV_AGENT_* in .env and are never created when NODE_ENV=production.
 */
import 'dotenv/config';
import { prisma } from './db.js';
import { hashPassword } from './auth.js';

const reset = process.argv.includes('--reset');

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

const RESTAURANTS = [
  { instanceName: 'bella-napoli', displayName: 'Bella Napoli Pizzeria', phoneNumber: '15550100101', status: 'open' },
  { instanceName: 'burger-barn', displayName: 'Burger Barn', phoneNumber: '15550100202', status: 'open' },
  { instanceName: 'sakura-sushi', displayName: 'Sakura Sushi', phoneNumber: '15550100303', status: 'open' },
  { instanceName: 'taco-fiesta', displayName: 'Taco Fiesta', phoneNumber: '15550100404', status: 'open' },
];

async function seedDevUsers() {
  if (process.env.NODE_ENV === 'production') {
    console.log('NODE_ENV=production — skipping dev users (create real ones with `npm run users -- create`).');
    return;
  }
  const devUsers = [
    { email: process.env.DEV_ADMIN_EMAIL, password: process.env.DEV_ADMIN_PASSWORD, name: 'Dev Admin', role: 'ADMIN' },
    { email: process.env.DEV_AGENT_EMAIL, password: process.env.DEV_AGENT_PASSWORD, name: 'Dev Agent', role: 'AGENT' },
  ];
  for (const u of devUsers) {
    if (!u.email || !u.password) continue;
    const email = u.email.toLowerCase();
    const passwordHash = await hashPassword(u.password);
    await prisma.user.upsert({
      where: { email },
      create: { email, name: u.name, role: u.role, passwordHash },
      update: { passwordHash, role: u.role, disabled: false },
    });
    console.log(`Dev user ready: ${email} (${u.role})`);
  }
}

async function main() {
  await seedDevUsers();
  if (reset) {
    await prisma.instance.deleteMany({ where: { isDemo: true } });
  } else if ((await prisma.instance.count({ where: { isDemo: true } })) > 0) {
    console.log('Demo restaurants already exist — skipping (use --reset to recreate them).');
    return;
  }

  const insts = [];
  for (const r of RESTAURANTS) {
    insts.push(await prisma.instance.create({ data: { ...r, isDemo: true, token: `demo-token-${r.instanceName}` } }));
  }
  const [napoli, burger] = insts;

  // Chat 1: AI-handled order waiting for confirmation
  const c1 = await prisma.chat.create({
    data: {
      instanceId: napoli.id,
      remoteJid: '14155550123@s.whatsapp.net',
      customerName: 'Sarah Johnson',
      unreadCount: 0,
      lastMessageAt: minutesAgo(3),
    },
  });
  const order1 = await prisma.order.create({
    data: {
      chatId: c1.id,
      items: JSON.stringify([
        { name: 'Pepperoni Pizza', quantity: 2, unitPrice: 14 },
        { name: 'Coke', quantity: 2, unitPrice: 2.5 },
      ]),
      deliveryAddress: '221B Baker Street, Apt 4',
      subtotal: 33,
      deliveryFee: 2.99,
      total: 35.99,
      status: 'PENDING_CONFIRMATION',
      createdAt: minutesAgo(5),
    },
  });
  const c1Msgs = [
    { sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'Hi! Are you open for delivery?', at: 9 },
    { sender: 'AI', direction: 'OUTBOUND', type: 'TEXT', text: "Hi Sarah! 👋 Yes, we're delivering until 11pm. What can I get you?", at: 8.8 },
    {
      sender: 'CUSTOMER', direction: 'INBOUND', type: 'AUDIO', text: null,
      transcript: "I'd like two pepperoni pizzas and two cokes please", transcriptStatus: 'DONE', mediaSeconds: 4, at: 7,
    },
    { sender: 'AI', direction: 'OUTBOUND', type: 'TEXT', text: "Got it! 📝 2× Pepperoni Pizza, 2× Coke. What's the delivery address?", at: 6.8 },
    { sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: '221B Baker Street, Apt 4', at: 4 },
    {
      sender: 'AI', direction: 'OUTBOUND', type: 'TEXT', orderId: order1.id,
      text: "Here's your order:\n• 2× Pepperoni Pizza — $28.00\n• 2× Coke — $5.00\n\nSubtotal: $33.00\nDelivery: $2.99\n*Total: $35.99*\n📍 221B Baker Street, Apt 4\n\nShall I confirm this order? (yes / no)",
      at: 3,
    },
  ];
  for (const m of c1Msgs) {
    const { at, ...rest } = m;
    await prisma.message.create({ data: { ...rest, chatId: c1.id, status: m.direction === 'INBOUND' ? 'RECEIVED' : 'SENT', createdAt: minutesAgo(at) } });
  }
  await prisma.chat.update({ where: { id: c1.id }, data: { lastMessagePreview: '🤖 Shall I confirm this order? (yes / no)' } });

  // Chat 2: human takeover with unread message
  const c2 = await prisma.chat.create({
    data: {
      instanceId: napoli.id,
      remoteJid: '447700900456@s.whatsapp.net',
      customerName: 'Marco Rossi',
      isAiActive: false,
      takeoverBy: 'Manager',
      takeoverAt: minutesAgo(15),
      unreadCount: 2,
      lastMessageAt: minutesAgo(1),
      lastMessagePreview: 'Can someone call me please?',
    },
  });
  const c2Msgs = [
    { sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'My order from yesterday was missing the garlic bread 😕', at: 20 },
    { sender: 'AI', direction: 'OUTBOUND', type: 'TEXT', text: "I'm sorry to hear that, Marco! I'm connecting you with a member of our team now. 🙋", at: 19.8 },
    { sender: 'SYSTEM', direction: 'OUTBOUND', type: 'SYSTEM', text: 'AI bot requested a human agent', at: 19.7 },
    { sender: 'SYSTEM', direction: 'OUTBOUND', type: 'SYSTEM', text: 'Human takeover by Manager', at: 15 },
    { sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'Hello?', at: 2 },
    { sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'Can someone call me please?', at: 1 },
  ];
  for (const m of c2Msgs) {
    const { at, ...rest } = m;
    await prisma.message.create({ data: { ...rest, chatId: c2.id, status: m.direction === 'INBOUND' ? 'RECEIVED' : 'SENT', createdAt: minutesAgo(at) } });
  }

  // Chat 3: completed order, sent to kitchen
  const c3 = await prisma.chat.create({
    data: {
      instanceId: napoli.id,
      remoteJid: '12125550188@s.whatsapp.net',
      customerName: 'Aisha Khan',
      lastMessageAt: minutesAgo(42),
      lastMessagePreview: '🤖 Perfect! ✅ Your order has been sent to the kitchen.',
    },
  });
  await prisma.order.create({
    data: {
      chatId: c3.id,
      items: JSON.stringify([
        { name: 'Margherita Pizza', quantity: 1, unitPrice: 12 },
        { name: 'Caesar Salad', quantity: 1, unitPrice: 9 },
        { name: 'Tiramisu', quantity: 2, unitPrice: 6 },
      ]),
      deliveryAddress: '15 Park Avenue, Floor 3',
      subtotal: 33,
      deliveryFee: 2.99,
      total: 35.99,
      status: 'SENT_TO_KITCHEN',
      createdAt: minutesAgo(45),
    },
  });
  await prisma.message.createMany({
    data: [
      { chatId: c3.id, sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'One margherita, a caesar salad and 2 tiramisu to 15 Park Avenue, Floor 3', status: 'RECEIVED', createdAt: minutesAgo(45) },
      { chatId: c3.id, sender: 'AI', direction: 'OUTBOUND', type: 'TEXT', text: 'Total $35.99 — shall I confirm?', status: 'SENT', createdAt: minutesAgo(44) },
      { chatId: c3.id, sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'Yes please', status: 'RECEIVED', createdAt: minutesAgo(43) },
      { chatId: c3.id, sender: 'AI', direction: 'OUTBOUND', type: 'TEXT', text: 'Perfect! ✅ Your order has been sent to the kitchen. Estimated delivery: 35–45 minutes.', status: 'SENT', createdAt: minutesAgo(42) },
    ],
  });

  // Burger Barn: one fresh AI chat
  const c4 = await prisma.chat.create({
    data: {
      instanceId: burger.id,
      remoteJid: '13105550199@s.whatsapp.net',
      customerName: 'Diego Alvarez',
      unreadCount: 1,
      lastMessageAt: minutesAgo(6),
      lastMessagePreview: 'Do you have veggie burgers?',
    },
  });
  await prisma.message.create({
    data: { chatId: c4.id, sender: 'CUSTOMER', direction: 'INBOUND', type: 'TEXT', text: 'Do you have veggie burgers?', status: 'RECEIVED', createdAt: minutesAgo(6) },
  });

  console.log(`Seeded ${insts.length} restaurants and 4 conversations.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
