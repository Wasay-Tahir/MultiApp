# MultiGram

> **This branch builds MultiGram**, a version of MultiApp Desktop for Instagram: up to 10 separate Instagram accounts in one window. The app is in `desktop-electron/` and is run and built with the same commands as MultiApp Desktop below. It installs alongside the other apps and keeps its own accounts. The rest of this README describes the original MultiApp.

# MultiApp

This repository has two independent ways to manage multiple WhatsApp restaurant numbers:

- **[MultiApp Desktop](#multiapp-desktop)** (`desktop-electron/`) — a desktop app that opens several real, isolated WhatsApp Web sessions in one window. No backend, no server to run — this is the actively used approach.
- **MultiApp web app** (`server/` + `src/`) — the original browser dashboard and integration middleware, built around [Evolution API v2](https://docs.evolutionfoundation.com.br/evolution-api/installation). Kept in the repo, not actively developed further.

## MultiApp Desktop

A desktop app (macOS + Windows) that embeds `web.whatsapp.com` once per account, each with its own isolated, persistent session — like having several browser profiles, but in one window with a single sidebar to switch between them.

- 🔒 **Isolated sessions** — each account gets its own `WebContentsView` and session partition. Logins, cookies and local storage never cross accounts.
- 🔔 **Real desktop notifications** — new messages trigger native OS notification banners, tagged with the account name (`[Downtown location] ...`), that focus the window and switch to the right account when clicked.
- 📞 **Calls** — incoming calls show WhatsApp's own call card; microphone/camera access can be granted per account to actually answer them.
- 🔐 **Per-account permissions panel** — a lock icon on each account lets you see and toggle notification/mic/camera access directly, instead of only reacting to WhatsApp's own prompts.
- 🔟 **Up to 10 accounts**, all kept live at once so background badges and notifications work for every account, not just the one you're viewing.

![MultiApp Desktop architecture](docs/architecture-desktop.png)

The Electron **main process** (`desktop-electron/src/main.ts`) owns one `WebContentsView` per account and persists the account list to `accounts.json`. WhatsApp Web's own `Notification` API is wrapped (via a script injected into each account's page) to prefix the title with the account name and route a click back through IPC to focus the window and switch accounts. The renderer (`renderer/`) is a small, framework-free glassmorphism-styled UI — just the sidebar, an add-account dialog, and a permissions dialog.

The interactive version of this diagram is [`docs/architecture-desktop.html`](docs/architecture-desktop.html) (download and open in a browser); its source is [`docs/architecture-desktop.json`](docs/architecture-desktop.json).

### Running MultiApp Desktop

```bash
cd desktop-electron
npm install
npm run start          # build + launch for development
```

### Building an installer

```bash
cd desktop-electron
npm run dist:mac        # portable macOS .app (via @electron/packager under the hood for signing flexibility)
npm run dist:win        # Windows installer (NSIS, via electron-builder) — also builds fine cross-platform from macOS
```

Windows builds need Node ≥ 22 on the machine actually running the build step (Electron's own installer/build tooling requires it), even though the app itself runs fine on older Windows.

---

## MultiApp web app

A centralized dashboard and integration middleware for running up to **10 WhatsApp restaurant numbers** at once through [Evolution API v2](https://docs.evolutionfoundation.com.br/evolution-api/installation).

- 📥 **Webhook bridge**: receives `MESSAGES_UPSERT`, `CONNECTION_UPDATE` and `QRCODE_UPDATED` from Evolution API.
- 🎤 **Voice notes → text**: downloads `.ogg`/`.opus` voice notes, sends them through your existing STT service, and attaches the transcript.
- 🤖 **AI ordering bot**: forwards each message to your existing bot (`POST /ai/chat`), sends the reply back over WhatsApp, and captures the structured order. Disabled by default — see `AI_ENABLED` below.
- 🙋 **Human-in-the-loop**: a per-chat **AI Bot Active / Human Takeover** switch. During a takeover the bot is bypassed, the dashboard plays a sound and shows a desktop alert, and staff reply manually.
- 🧾 **Order Inspector**: items, address and totals, plus a status pipeline `PENDING_CONFIRMATION → SENT_TO_KITCHEN → OUT_FOR_DELIVERY → COMPLETED`.
- ⚡ **Real-time** over Socket.io, in a WhatsApp dark theme (`#0b141a`, `#1f2c34`, `#00a884`).

### Architecture

![MultiApp architecture](docs/architecture.png)

A customer's WhatsApp message or call reaches **Evolution API**, which posts it to the MultiApp webhook. The server transcribes voice notes, asks the AI bot for the next order turn, stores everything with Prisma, and streams updates to the dashboard over REST and Socket.io. Staff sign in to the dashboard to reply, take over a chat or update an order.

The interactive version (zoom, search, light/dark themes, export) is [`docs/architecture.html`](docs/architecture.html); download it and open it in a browser. Its source is [`docs/architecture.json`](docs/architecture.json).


---

## Quick start (demo mode, no external services needed)

Requirements: **Node.js ≥ 18.18**.

```bash
npm install
cp .env.example .env
npm run db:push
npm run db:seed          # dev login users + 4 demo restaurants with sample chats and orders
npm run dev              # API on :4000, dashboard on http://localhost:5173
```

Sign in with the dev credentials from `.env` (`DEV_ADMIN_EMAIL` / `DEV_ADMIN_PASSWORD`, or the `DEV_AGENT_*` pair). Change them in `.env` and re-run `npm run db:seed` to update them.

If `EVO_API_URL` is empty, MultiApp runs in **demo mode**:

- Outbound WhatsApp messages are stored but not sent.
- If `AI_BOT_URL` is empty, a **built-in mock ordering bot** answers. Try "2 pepperoni pizzas and a coke", then an address, then "yes".
- If `STT_SERVICE_URL` is empty, voice notes get a **stub transcript**.
- The **Simulate** button (🧪 in the chat list header) injects Evolution-shaped webhooks through the *same* code path production uses. It works for text and voice notes.

You can also send a raw webhook yourself:

```bash
curl -X POST "http://localhost:4000/api/webhook?secret=change-me-webhook-secret" \
  -H 'Content-Type: application/json' \
  -d '{"event":"messages.upsert","instance":"bella-napoli","data":{"key":{"remoteJid":"15557778888@s.whatsapp.net","fromMe":false,"id":"TEST1"},"pushName":"Test","message":{"conversation":"Hi, what is on the menu?"}}}'
```

---

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `API_PORT` / `PORT` | – | `4000` | Port of the API server. `API_PORT` takes precedence, so tools or hosts that inject `PORT` for other purposes don't collide with it. |
| `PUBLIC_URL` | ✔ prod | `http://localhost:4000` | Public base URL of this server. Evolution posts webhooks to `${PUBLIC_URL}/api/webhook`, and the STT service downloads voice notes from `${PUBLIC_URL}/media/…`. |
| `CORS_ORIGIN` | – | `http://localhost:5173` | Allowed dashboard origin(s), comma-separated. Only needed when the dashboard is served from another origin. |
| `DATABASE_URL` | ✔ | `file:./multiapp.db` | Prisma connection string. |
| `EVO_API_URL` | ✔ prod | *(empty → demo mode)* | Base URL of Evolution API v2, e.g. `http://evolution:8080`. |
| `EVO_GLOBAL_KEY` | ✔ prod | – | Evolution `AUTHENTICATION_API_KEY`, used to create, connect and delete instances. Each instance's own token (returned at creation and stored in the DB) is sent as `apikey` on `sendText`. |
| `WEBHOOK_SECRET` | recommended | – | Appended to the webhook URL as `?secret=` and checked in constant time on every call. It can also be sent as the `x-webhook-secret` header. |
| `STT_SERVICE_URL` | – | *(stub)* | Your speech-to-text endpoint (see the contract below). |
| `STT_API_KEY` | – | – | Sent as `Authorization: Bearer …` to the STT service. |
| `AI_BOT_URL` | – | *(mock bot)* | Base URL of your AI chat bot. MultiApp calls `POST ${AI_BOT_URL}/ai/chat`. |
| `AI_BOT_API_KEY` | – | – | Sent as `Authorization: Bearer …` to the AI bot. |
| `AI_BOT_TIMEOUT_MS` | – | `30000` | Timeout for AI bot calls. When it fails or times out, a human alert is raised. |
| `SESSION_TTL_HOURS` | – | `168` | How long a login session lasts. |
| `DASHBOARD_TOKEN` | – | – | Optional service token for scripts: `Authorization: Bearer <token>` acts as an ADMIN API user. |
| `DEV_ADMIN_EMAIL` / `DEV_ADMIN_PASSWORD`, `DEV_AGENT_EMAIL` / `DEV_AGENT_PASSWORD` | dev only | – | Login users created by `npm run db:seed`. They are never created when `NODE_ENV=production`. |
| `MAX_INSTANCES` | – | `10` | Maximum number of WhatsApp accounts. |
| `MEDIA_DIR` | – | `./storage/media` | Where downloaded voice notes are stored. |
| `LOG_LEVEL` | – | `debug` (dev) / `info` (prod) | `debug`, `info`, `warn` or `error`. |

---

## Connecting a real Evolution API v2

1. Run Evolution API. Here is a minimal example; see the Evolution docs for the Postgres and Redis setup it needs:

   ```bash
   docker run -d --name evolution -p 8080:8080 \
     -e AUTHENTICATION_API_KEY=your-global-key \
     evoapicloud/evolution-api:v2.3.7
   ```

2. Set `EVO_API_URL=http://localhost:8080`, `EVO_GLOBAL_KEY=your-global-key`, and a `PUBLIC_URL` that the Evolution container can reach. From Docker on macOS that is usually `http://host.docker.internal:4000`.
3. In the dashboard, click **Add account**. MultiApp calls `POST /instance/create` with `qrcode: true`, `integration: WHATSAPP-BAILEYS`, and a webhook config:

   ```json
   { "url": "${PUBLIC_URL}/api/webhook?secret=…", "byEvents": false, "base64": true,
     "events": ["MESSAGES_UPSERT", "CONNECTION_UPDATE", "QRCODE_UPDATED"] }
   ```

4. Scan the QR code in the pairing modal. It refreshes live from `QRCODE_UPDATED` and closes by itself when `CONNECTION_UPDATE` reports `open`.

**Instances that already exist**: insert them into the `Instance` table with their token, or create them through the UI with the same name. Then click **Check status** in the pairing modal, which also re-applies the webhook through `POST /webhook/set/{instance}`. A background job reconciles connection states from `GET /instance/fetchInstances` every 30 seconds.

`byEvents: true` is also supported: MultiApp accepts `POST /api/webhook/:event`, for example `/api/webhook/messages-upsert`.

### Evolution API calls used

| Purpose | Call |
|---|---|
| Create instance + webhook | `POST /instance/create` (global key) |
| QR / pairing code | `GET /instance/connect/{instance}` |
| Connection state | `GET /instance/connectionState/{instance}`, `GET /instance/fetchInstances` |
| Send reply | `POST /message/sendText/{instanceName}`, header `apikey: {instanceToken}`, body `{ number, text }` |
| Typing indicator | `POST /chat/sendPresence/{instance}` |
| Voice-note download (when the webhook has no base64) | `POST /chat/getBase64FromMediaMessage/{instance}` |
| Logout / delete | `DELETE /instance/logout/{instance}`, `DELETE /instance/delete/{instance}` |

---

## Integration contracts

### STT service: `transcribeAudio(mediaUrl)` → `server/services/stt.ts`

```http
POST ${STT_SERVICE_URL}
{ "mediaUrl": "https://multiapp.example.com/media/<uuid>.ogg", "mimetype": "audio/ogg; codecs=opus" }

200 → { "text": "two pepperoni pizzas please", "language": "en", "confidence": 0.94 }
```

`transcript` is also accepted in place of `text`. If transcription fails, the message is marked `FAILED`, the AI bot is skipped, and a human alert is raised.

### AI chat bot: `POST ${AI_BOT_URL}/ai/chat` → `server/services/aiBot.ts`

Request (`AiChatRequest` in `shared/types.ts`):

```json
{
  "sessionId": "<chatId>",
  "instanceName": "bella-napoli",
  "restaurantName": "Bella Napoli Pizzeria",
  "customer": { "jid": "15557778888@s.whatsapp.net", "phone": "15557778888", "name": "Sarah" },
  "message": { "type": "AUDIO", "text": "two pepperoni pizzas please", "isTranscribed": true },
  "history": [{ "role": "user", "content": "hi" }, { "role": "assistant", "content": "Welcome!" }],
  "currentOrder": { "items": [], "status": "DRAFT", "...": "..." }
}
```

Response (`AiChatResponse`):

```json
{
  "reply": "Got it! What's the delivery address?",
  "order": {
    "items": [{ "name": "Pepperoni Pizza", "quantity": 2, "unitPrice": 14 }],
    "deliveryAddress": null, "currency": "USD", "deliveryFee": 2.99, "total": 30.99,
    "status": "PENDING_CONFIRMATION"
  },
  "handoff": false
}
```

- `reply` may be a string or an array of strings (sent in order). `message` and `response` are also accepted as the field name.
- `order` is upserted into the chat's open order (`DRAFT` or `PENDING_CONFIRMATION`); otherwise a new order is created. It is pushed to the dashboard as `order:update`.
- `handoff: true` switches the chat to **Human Takeover** and alerts the staff.

---

## Human-in-the-loop state machine

```
          ┌──────────── staff toggles "Human Takeover" / agent sends a reply / bot returns handoff:true ─────────┐
          │                                                                                                   ▼
 ┌──────────────────┐   inbound msg → STT (if audio) → AI bot → reply              ┌───────────────────────────┐
 │ isAiActive = true│ ─────────────────────────────────────────────────────────▶  │ isAiActive = false        │
 │  (default)       │ ◀──────────────────── staff toggles "AI Bot Active" ──────── │ inbound msg → alert:human │
 └──────────────────┘                                                              │ staff replies via sendText│
                                                                                   └───────────────────────────┘
```

- Messages from the same customer are processed **in order** through a per-chat queue, so the bot never gets two turns for one conversation at the same time.
- If staff take over while the bot is still thinking, its late reply is **dropped**.
- `fromMe` messages sent straight from the restaurant phone are stored as agent messages ("Phone") and never go to the bot. Echoes of MultiApp's own sends are deduplicated by WhatsApp message id.
- Group chats, status broadcasts and newsletters are ignored.

---

## Per-account settings (admins: ⋮ → Settings)

| Setting | Effect |
|---|---|
| **AI mode: AI answers everyone** (default) | Every new one-to-one chat gets the bot. |
| **AI mode: AI only for new contacts** | On a contact's first message, MultiApp asks Evolution whether an *earlier* message exists with that contact. That covers the history WhatsApp synced at pairing, which needs `DATABASE_SAVE_DATA_HISTORIC=true` on Evolution. If one exists, the chat starts in Human Takeover; if not, the bot answers. If the lookup fails, the chat goes to a human. Staff can still switch the AI on per chat. |
| **AI mode: Human only** | The bot never replies on this number, and every message alerts staff. Per-chat AI states are kept for when you switch back. |
| **Pause AI when staff reply from the phone** (default on) | A message sent from the restaurant's own WhatsApp app switches that chat to Human Takeover. Echoes of MultiApp's own sends are recognised and don't trigger it. |
| **Ignored numbers** | Messages from these numbers are dropped before anything is stored: no bot, no inbox, no alert. Entries apply to one account or to all accounts. Adding a number deletes its existing chat. You can also ignore someone from a chat's ⋮ menu. |

## Incoming calls

MultiApp shows that a call is coming in but **doesn't answer calls**. When someone calls a connected number, Evolution's `CALL` webhook makes MultiApp play a chime, show a desktop alert and a toast, and log the call in the customer's chat (ringing, then missed, declined or ended). Staff pick up on the restaurant phone. Calls are never auto-rejected or auto-answered. Answering in the browser via Wavoip was tried and removed for now: signalling worked but no audio connected.

## Staying in WhatsApp's good graces

No tool can guarantee a number is never restricted, and the unofficial (QR/Baileys) connection is against WhatsApp's terms. MultiApp reduces the risk by behaving like a support inbox, not a broadcaster:

- **Reply-only:** it only messages customers who wrote to that number in the last 24 h. It never starts conversations or sends promotions.
- **Daily cap** per number (default 1000, adjustable in Settings) with a warning when reached, and one message at a time per number.
- **Safe Evolution settings** applied to each instance: groups ignored, no fake "always online", statuses not read.
- **Health alerts:** if WhatsApp logs a number out (401), restricts it (403) or replaces the session (440), a persistent alert appears and the reason is stored on the account.
- Tips: use an established number, don't share one number across several servers, and keep the phone online.
- The fully official option is the WhatsApp Cloud API (`WHATSAPP-BUSINESS` in Evolution), which needs a migration.

## Users & login

The dashboard requires a sign-in. Passwords are hashed with scrypt, and sessions are random tokens stored hashed in the DB and sent as an **httpOnly, SameSite=Lax cookie** (`Secure` over HTTPS). The same cookie authenticates the Socket.io connection. After 8 failed attempts, an IP or email is locked out for 15 minutes.

| Role | Can do |
|---|---|
| `ADMIN` | Everything, including adding, pairing, unpairing and removing WhatsApp accounts |
| `AGENT` | Read and reply to chats, take over or resume the AI, update orders |

Replies, takeovers and order updates are recorded under the signed-in user's name.

```bash
npm run users -- list
npm run users -- create --email jane@resto.com --name "Jane" --role ADMIN   # prints a generated password
npm run users -- reset-password --email jane@resto.com                     # also signs them out everywhere
npm run users -- disable --email jane@resto.com
```

## Real-time events (Socket.io)

| Event | Payload | When |
|---|---|---|
| `instance:update` | `InstanceDTO` | Connection state changed, or the unread / human-chat counters changed |
| `instance:qr` | `QrCodePayload` | New QR or pairing code from Evolution |
| `instance:removed` | `{ id }` | An account was removed |
| `chat:upsert` | `ChatDTO` | New chat, last message, unread count, takeover state or order status changed |
| `chat:message` | `MessageDTO` | A new inbound, outbound or system message |
| `message:update` | `MessageDTO` | A transcript arrived, or a send succeeded or failed |
| `order:update` | `OrderDTO` | The AI bot or staff changed an order |
| `ai:typing` | `{ chatId, typing }` | The bot is generating a reply |
| `alert:human` | `HumanAlert` | A message arrived during takeover, the bot requested a handoff, or the bot failed |

## REST API (dashboard)

All routes live under `/api` and need a signed-in session. The exceptions are `/api/health`, `/api/webhook` (protected by the webhook secret) and `/api/auth/login`. `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/auth/me` handle sessions.

| Method & path | Description |
|---|---|
| `GET /meta` | Demo mode and which services are configured |
| `GET /instances` · `POST /instances` · `DELETE /instances/:id` | List, create or delete accounts (max `MAX_INSTANCES`) |
| `GET /instances/:id/qr` · `POST /instances/:id/refresh` · `POST /instances/:id/logout` | Pairing and status |
| `GET /instances/:id/chats?filter=all\|ai\|human&q=` | Chat inbox |
| `GET /chats/:id/messages` · `POST /chats/:id/messages` | History / manual agent reply (switches the chat to takeover) |
| `PATCH /chats/:id/ai` `{ isAiActive, agentName }` | The takeover switch |
| `POST /chats/:id/read` | Clear the unread count |
| `GET /chats/:id/orders` · `PATCH /orders/:id` `{ status, notifyCustomer }` | Order Inspector |
| `POST /dev/simulate` | Inject a fake inbound message. Disabled in production unless in demo mode. |
| `GET /api/health` | Liveness and DB check |

---

## Project structure

```
desktop-electron/src/main.ts        Electron main process: window, per-account WebContentsView, permissions, notifications
desktop-electron/src/preload.ts     contextBridge API exposed to the sidebar renderer
desktop-electron/src/accountPreload.ts  IPC bridge injected into each account's WhatsApp Web page
desktop-electron/src/store.ts       accounts.json persistence
desktop-electron/renderer/          Sidebar UI: index.html + renderer.js (no framework)

shared/types.ts            Data models shared by server and client (instances, messages, transcripts, orders, socket events)
server/server.ts           Express + Socket.io bootstrap, security headers, static hosting, state reconciler
server/webhook/            Evolution webhook router + payload parser
server/pipeline.ts         Inbound pipeline, takeover state machine, order upserts, outbound sends
server/services/           evolution.ts (REST client), stt.ts, aiBot.ts, mockBot.ts
server/routes/api.ts       Dashboard REST API
server/seed.ts             Demo data
prisma/schema.prisma       Instance, Chat, Message, Order
src/Dashboard.tsx          App shell: account switcher | chat inbox | conversation | order inspector
src/components/            AccountSwitcher, ChatList, ChatView, MessageBubble, TakeoverToggle, OrderInspector,
                           QrModal, AddInstanceModal, SimulatorModal, Toaster, TokenGate, ui/* (shadcn-style)
src/hooks/useMultiApp.ts  REST bootstrap + Socket.io subscriptions + actions
```

## Production

```bash
npm ci
npm run db:push          # or use prisma migrate for managed migrations
npm run build            # dist/client (Vite) + dist/server/server.js (esbuild)
npm start                # serves dashboard + API + Socket.io on one port
```

- Put it behind HTTPS (nginx, Caddy or a cloud load balancer) with WebSocket upgrades enabled for `/socket.io`.
- Create real users with `npm run users -- create …`; dev users are never seeded in production. Set `WEBHOOK_SECRET`, and point `PUBLIC_URL` at the public HTTPS address.
- **PostgreSQL**: in `prisma/schema.prisma`, change `provider = "sqlite"` to `"postgresql"`, set `DATABASE_URL=postgresql://…`, and run `npm run db:push`. The schema stores JSON as strings, so no other changes are needed.
- `MEDIA_DIR` must be on persistent storage (a volume) if voice notes need to survive redeploys.
- Keep one server process: the per-chat queue and the Socket.io broadcasts live in memory. To scale horizontally, add the Socket.io Redis adapter and a distributed lock per chat.

## CI (GitLab)

`.gitlab-ci.yml` runs on merge requests and the default branch. Each job installs its own dependencies from the npm cache; `node_modules` is deliberately not passed between jobs as an artifact, because it exceeds GitLab's artifact size limit.

| Stage | Job | What it does |
|---|---|---|
| verify | `typecheck` | `npm ci` from a cache keyed on `package-lock.json`, then TypeScript checks for client and server |
| verify | `audit` | `npm audit` for production dependencies (informational, doesn't block) |
| build | `build` | Vite client and esbuild server bundle, kept as an artifact for a week |
| test | `smoke-test` | `scripts/ci-smoke.sh`: boots the built app on a throwaway SQLite DB in demo mode and checks health, the served dashboard, login (and wrong password), API protection, the webhook secret, and a webhook message that produces an AI bot reply |

Run the smoke test locally with `npm run build && ./scripts/ci-smoke.sh`. It never touches your `.env` database.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Syncs the DB schema, then starts the API (tsx watch) and Vite with a proxy |
| `npm run build` / `npm start` | Production build / run |
| `npm run typecheck` | TypeScript checks for client and server |
| `npm run db:seed [-- --reset]` | Seed demo data (`--reset` wipes it first) |
| `npm run db:studio` | Prisma Studio |
