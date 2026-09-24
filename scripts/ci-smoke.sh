#!/usr/bin/env bash
# CI smoke test: build output boots, seeds, serves the SPA, and the auth-protected API works.
# Uses a throwaway SQLite DB and demo mode (no Evolution, STT or AI bot needed).
set -euo pipefail

PORT="${SMOKE_PORT:-4210}"
DB_FILE="$(mktemp -u "${TMPDIR:-/tmp}/multibite-ci-XXXXXX.db")"
export DATABASE_URL="file:${DB_FILE}"
export API_PORT="$PORT"
export PUBLIC_URL="http://localhost:${PORT}"
export EVO_API_URL="" EVO_GLOBAL_KEY="" STT_SERVICE_URL="" AI_BOT_URL=""
export WEBHOOK_SECRET="ci-webhook-secret"
export MEDIA_DIR="$(mktemp -d)"
export DEV_ADMIN_EMAIL="admin@ci.local" DEV_ADMIN_PASSWORD="ci-admin-password-1"
export DEV_AGENT_EMAIL="agent@ci.local" DEV_AGENT_PASSWORD="ci-agent-password-1"

cleanup() { [ -n "${SERVER_PID:-}" ] && kill "$SERVER_PID" 2>/dev/null || true; rm -f "$DB_FILE" "${DB_FILE}-journal"; rm -rf "$MEDIA_DIR"; }
trap cleanup EXIT

fail() { echo "✖ $*" >&2; [ -f "${LOG:-}" ] && { echo "--- server log ---"; tail -30 "$LOG"; }; exit 1; }
ok()   { echo "✔ $*"; }

npx prisma db push --skip-generate --accept-data-loss >/dev/null
NODE_ENV=development npx tsx server/seed.ts >/dev/null
ok "database pushed and seeded"

LOG="$(mktemp)"
NODE_ENV=production node dist/server/server.js >"$LOG" 2>&1 &
SERVER_PID=$!

for _ in $(seq 1 40); do curl -fs "localhost:${PORT}/api/health" >/dev/null 2>&1 && break; sleep 0.5; done
curl -fs "localhost:${PORT}/api/health" | grep -q '"ok":true' || fail "health check failed"
ok "server healthy"

[ "$(curl -s -o /dev/null -w '%{http_code}' "localhost:${PORT}/")" = "200" ] || fail "dashboard (SPA) not served"
ok "dashboard served"

[ "$(curl -s -o /dev/null -w '%{http_code}' "localhost:${PORT}/api/instances")" = "401" ] || fail "API is not protected"
ok "API requires login"

[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "localhost:${PORT}/api/auth/login" -H 'Content-Type: application/json' -d '{"email":"admin@ci.local","password":"wrong-password"}')" = "401" ] || fail "wrong password was accepted"
ok "wrong password rejected"

JAR="$(mktemp)"
curl -fs -c "$JAR" -X POST "localhost:${PORT}/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"email":"admin@ci.local","password":"ci-admin-password-1"}' | grep -q '"role":"ADMIN"' || fail "admin login failed"
ok "admin login works"

curl -fs -b "$JAR" "localhost:${PORT}/api/instances" | grep -q 'bella-napoli' || fail "demo restaurants missing"
ok "demo restaurants listed"

[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "localhost:${PORT}/api/webhook?secret=wrong" -H 'Content-Type: application/json' -d '{}')" = "401" ] || fail "webhook accepted a bad secret"
ok "webhook secret enforced"

# A customer message through the real webhook path → the (mock) AI bot must answer.
curl -fs -X POST "localhost:${PORT}/api/webhook?secret=ci-webhook-secret" -H 'Content-Type: application/json' \
  -d '{"event":"messages.upsert","instance":"bella-napoli","data":{"key":{"remoteJid":"15550009999@s.whatsapp.net","fromMe":false,"id":"CISMOKE1"},"pushName":"CI","message":{"conversation":"2 pepperoni pizzas please"}}}' >/dev/null
for _ in $(seq 1 30); do
  IID="$(curl -fs -b "$JAR" "localhost:${PORT}/api/instances" | python3 -c "import sys,json; print(next(i['id'] for i in json.load(sys.stdin) if i['instanceName']=='bella-napoli'))")"
  curl -fs -b "$JAR" "localhost:${PORT}/api/instances/${IID}/chats" | grep -q "Got it" && { ok "message → AI bot reply → order flow works"; echo "smoke test passed"; exit 0; }
  sleep 0.5
done
fail "AI bot did not reply to the webhook message"
