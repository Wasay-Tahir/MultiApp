import { useState } from 'react';
import { AlertCircle, Bot, Eye, EyeOff, Headset, Loader2, Lock, Mail, Mic, Store } from 'lucide-react';
import type { AuthUserDTO } from '../../shared/types';
import { api, ApiError } from '@/lib/api';
import { Button } from './ui/button';
import { Label } from './ui/input';
import { cn } from '@/lib/utils';

const REMEMBER_KEY = 'multibite.lastEmail';

function readEmail() {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? '';
  } catch {
    return '';
  }
}

const FEATURES = [
  { icon: Store, text: 'Up to 10 restaurant WhatsApp numbers in one inbox' },
  { icon: Bot, text: 'AI bot takes orders around the clock' },
  { icon: Mic, text: 'Voice notes transcribed automatically' },
  { icon: Headset, text: 'Take over any chat in one click' },
];

export function LoginScreen({ onSignedIn, sessionExpired }: { onSignedIn: (user: AuthUserDTO) => void; sessionExpired?: boolean }) {
  const [email, setEmail] = useState(readEmail);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.login(email.trim(), password);
      try {
        localStorage.setItem(REMEMBER_KEY, user.email);
      } catch {
        /* ignore */
      }
      onSignedIn(user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server. Is it running?');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-full flex-col bg-wa-bg">
      {/* WhatsApp-Web style brand band */}
      <div className="absolute inset-x-0 top-0 h-[222px] bg-wa-greenDark" aria-hidden />

      <header className="relative flex items-center gap-3 px-6 pt-7 sm:px-10">
        <div className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-white">
          <Store className="size-5" />
        </div>
        <span className="text-[15px] font-semibold uppercase tracking-wider text-white">MultiBite</span>
      </header>

      <main className="relative flex flex-1 items-start justify-center px-4 pb-10 pt-8 sm:pt-12">
        <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-wa-border bg-wa-panel shadow-2xl md:grid-cols-[1.1fr_1fr]">
          {/* Form */}
          <form onSubmit={submit} className="space-y-5 p-7 sm:p-10" noValidate>
            <div>
              <h1 className="text-2xl font-light text-wa-text">Sign in to your dashboard</h1>
              <p className="mt-1.5 text-sm text-wa-muted">Manage your restaurants' WhatsApp orders in real time.</p>
            </div>

            {sessionExpired && !error && (
              <div className="flex items-start gap-2 rounded-lg bg-wa-warn/10 px-3 py-2.5 text-sm text-wa-warn">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                Your session has ended. Please sign in again.
              </div>
            )}
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg bg-wa-danger/10 px-3 py-2.5 text-sm text-wa-danger">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {error}
              </div>
            )}

            <div>
              <Label htmlFor="email">Email</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-wa-muted" />
                <input
                  id="email"
                  type="email"
                  autoComplete="username"
                  autoFocus={!email}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@restaurant.com"
                  className="h-11 w-full rounded-lg bg-wa-surface pl-10 pr-3 text-[15px] text-wa-text placeholder:text-wa-muted outline-none focus:ring-2 focus:ring-wa-green/60"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-wa-muted" />
                <input
                  id="password"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus={Boolean(email)}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="h-11 w-full rounded-lg bg-wa-surface pl-10 pr-11 text-[15px] text-wa-text placeholder:text-wa-muted outline-none focus:ring-2 focus:ring-wa-green/60"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-wa-muted hover:bg-wa-hover hover:text-wa-text"
                  aria-label={show ? 'Hide password' : 'Show password'}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full text-[15px]" disabled={busy || !email.trim() || !password}>
              {busy && <Loader2 className="animate-spin" />}
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>

            <p className="text-center text-xs text-wa-muted">
              Forgot your password? Ask an admin to reset it.
              {import.meta.env.DEV && (
                <span className="mt-1 block text-wa-muted/80">
                  Dev: credentials are in <code className="rounded bg-wa-surface px-1">.env</code> (DEV_ADMIN_*, DEV_AGENT_*).
                </span>
              )}
            </p>
          </form>

          {/* Feature panel */}
          <aside className="relative hidden flex-col justify-between border-l border-wa-border bg-wa-surface p-10 md:flex">
            <div className="chat-canvas absolute inset-0 opacity-60" aria-hidden />
            <div className="relative space-y-4">
              {/* Mini chat preview */}
              <div className="max-w-[85%] rounded-lg rounded-tl-none bg-wa-bubbleIn px-3 py-2 text-[13px] shadow">
                <span className="mb-0.5 block text-[11px] text-wa-muted">🎤 0:04 · [Audio Transcribed]</span>
                “Two pepperoni pizzas and a coke please”
              </div>
              <div className="ml-auto max-w-[85%] rounded-lg rounded-tr-none bg-wa-bubbleOut px-3 py-2 text-[13px] shadow">
                <span className="mb-0.5 flex items-center gap-1 text-[11px] text-wa-green">
                  <Bot className="size-3" /> AI Bot
                </span>
                Got it! 📝 What's the delivery address?
              </div>
            </div>
            <ul className="relative mt-8 space-y-3">
              {FEATURES.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm text-wa-text/90">
                  <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-wa-green/15 text-wa-green')}>
                    <Icon className="size-4" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </main>
    </div>
  );
}
