import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-wa-green text-wa-bg hover:bg-[#06cf9c]',
        secondary: 'bg-wa-surface text-wa-text hover:bg-wa-hover',
        outline: 'border border-wa-hover bg-transparent text-wa-text hover:bg-wa-surface',
        ghost: 'text-wa-muted hover:bg-wa-hover hover:text-wa-text',
        danger: 'bg-wa-danger/15 text-wa-danger hover:bg-wa-danger/25',
        warn: 'bg-wa-warn/15 text-wa-warn hover:bg-wa-warn/25',
      },
      size: {
        default: 'h-9 px-4',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-11 px-6',
        icon: 'h-9 w-9',
        iconSm: 'h-8 w-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, type = 'button', ...props }, ref) => (
  <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
));
Button.displayName = 'Button';
