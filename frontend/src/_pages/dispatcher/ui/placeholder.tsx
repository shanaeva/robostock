import { cn } from '@/shared/lib/utils';

export function Placeholder({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-field bg-foreground/10 motion-safe:animate-pulse',
        className,
      )}
    />
  );
}
