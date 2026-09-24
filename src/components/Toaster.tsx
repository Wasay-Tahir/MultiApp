import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { Toast } from '@/hooks/useMultiBite';
import { cn } from '@/lib/utils';

const ICONS = { info: Info, warn: AlertTriangle, error: XCircle, success: CheckCircle2 };
const TONES = {
  info: 'border-sky-400/40 text-sky-300',
  warn: 'border-wa-warn/50 text-wa-warn',
  error: 'border-wa-danger/50 text-wa-danger',
  success: 'border-wa-green/50 text-wa-green',
};

export function Toaster({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICONS[t.tone];
        return (
          <div
            key={t.id}
            className={cn('pointer-events-auto flex animate-slide-in gap-3 rounded-xl border bg-wa-surface p-3 shadow-2xl', TONES[t.tone])}
          >
            <Icon className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-wa-text">{t.title}</div>
              {t.body && <div className="mt-0.5 line-clamp-3 text-[13px] text-wa-muted">{t.body}</div>}
              {t.action && (
                <button
                  onClick={() => {
                    t.action!.onClick();
                    onDismiss(t.id);
                  }}
                  className="mt-1.5 text-[13px] font-semibold text-wa-green hover:underline"
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button onClick={() => onDismiss(t.id)} className="self-start rounded p-0.5 text-wa-muted hover:text-wa-text" aria-label="Dismiss">
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
