import { cn } from '@/shared/lib/utils';
import { Placeholder } from './placeholder';

export function PanelSkeleton({ className }: { className: string }) {
  return (
    <div
      className={cn(
        'overflow-hidden border-border bg-card px-6 max-lg:border-t',
        className,
      )}
    >
      <div className="flex h-15 items-center gap-3">
        <Placeholder className="h-4 w-20" />
        <Placeholder className="h-5 w-6 rounded-full" />
      </div>
      <div className="hidden lg:block">
        <Placeholder className="mb-3 h-9 w-full" />
        {['w-3/4', 'w-1/2', 'w-2/3'].map((width) => (
          <div
            key={width}
            className="flex items-center gap-3 border-b border-border py-5"
          >
            <Placeholder className="size-8" />
            <div className="flex-1 space-y-2">
              <Placeholder className={cn('h-3', width)} />
              <Placeholder className="h-2.5 w-2/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
