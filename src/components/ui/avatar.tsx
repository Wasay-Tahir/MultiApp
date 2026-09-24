import { cn, avatarColor, initials } from '@/lib/utils';

interface AvatarProps {
  name: string | null;
  seed: string;
  src?: string | null;
  size?: number;
  className?: string;
  children?: React.ReactNode;
}

export function Avatar({ name, seed, src, size = 40, className, children }: AvatarProps) {
  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      {src ? (
        <img src={src} alt="" className="h-full w-full rounded-full object-cover" />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center rounded-full font-semibold text-wa-bg"
          style={{ background: avatarColor(seed), fontSize: size * 0.38 }}
        >
          {initials(name)}
        </div>
      )}
      {children}
    </div>
  );
}
