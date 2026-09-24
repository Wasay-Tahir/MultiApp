import { Bot, Headset } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  isAiActive: boolean;
  onChange: (isAiActive: boolean) => void;
  disabled?: boolean;
}

/** Segmented [ AI Bot Active | Human Takeover ] switch shown in the chat header. */
export function TakeoverToggle({ isAiActive, onChange, disabled }: Props) {
  return (
    <div
      role="radiogroup"
      aria-label="Conversation handler"
      className={cn('relative flex rounded-full bg-wa-bg p-1 text-[12.5px] font-medium', disabled && 'opacity-50')}
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-1 w-[calc(50%-4px)] rounded-full transition-all duration-200',
          isAiActive ? 'left-1 bg-wa-green' : 'left-1/2 bg-wa-warn',
        )}
      />
      <button
        role="radio"
        aria-checked={isAiActive}
        disabled={disabled}
        onClick={() => !isAiActive && onChange(true)}
        className={cn(
          'relative z-10 flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 transition-colors',
          isAiActive ? 'text-wa-bg' : 'text-wa-muted hover:text-wa-text',
        )}
      >
        <Bot className="size-4" />
        <span className="hidden xl:inline">AI Bot Active</span>
        <span className="xl:hidden">AI Bot</span>
      </button>
      <button
        role="radio"
        aria-checked={!isAiActive}
        disabled={disabled}
        onClick={() => isAiActive && onChange(false)}
        className={cn(
          'relative z-10 flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 transition-colors',
          !isAiActive ? 'text-wa-bg' : 'text-wa-muted hover:text-wa-text',
        )}
      >
        <Headset className="size-4" />
        <span className="hidden xl:inline">Human Takeover</span>
        <span className="xl:hidden">Human</span>
      </button>
    </div>
  );
}
