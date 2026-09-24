import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export function Dialog({ open, onClose, title, description, children, footer, className }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={cn('relative w-full max-w-md animate-fade-in rounded-2xl border border-wa-border bg-wa-panel shadow-2xl', className)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-wa-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-wa-text">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-wa-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="rounded-full p-1 text-wa-muted hover:bg-wa-hover hover:text-wa-text" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-wa-border px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
