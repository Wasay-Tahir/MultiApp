import { cn } from '@/lib/utils';

interface TabsProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  items: { value: T; label: React.ReactNode; count?: number }[];
  className?: string;
}

export function Tabs<T extends string>({ value, onChange, items, className }: TabsProps<T>) {
  return (
    <div role="tablist" className={cn('flex gap-1.5', className)}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] transition-colors',
              active ? 'bg-wa-green/20 text-wa-green' : 'bg-wa-surface text-wa-muted hover:bg-wa-hover hover:text-wa-text',
            )}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 && (
              <span className={cn('text-[11px] tabular-nums', active ? 'text-wa-green' : 'text-wa-muted')}>{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
