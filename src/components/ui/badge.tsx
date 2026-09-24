import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center gap-1 rounded-full font-medium leading-none [&_svg]:size-3', {
  variants: {
    variant: {
      default: 'bg-wa-green text-wa-bg',
      muted: 'bg-wa-hover text-wa-muted',
      outline: 'border border-wa-hover text-wa-muted',
      ai: 'bg-wa-green/15 text-wa-green',
      human: 'bg-wa-warn/15 text-wa-warn',
      danger: 'bg-wa-danger/15 text-wa-danger',
      info: 'bg-sky-400/15 text-sky-300',
    },
    size: { default: 'px-2 py-1 text-[11px]', sm: 'px-1.5 py-0.5 text-[10px]', count: 'min-w-5 h-5 px-1.5 justify-center text-[11px]' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
