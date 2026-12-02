// Adapted from shadcn/ui (MIT).
import type { ComponentProps } from 'react';
import { cn } from '@/shared/lib/utils';

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn(
        'flex items-center gap-2 text-sm leading-none font-medium text-foreground',
        className,
      )}
      {...props}
    />
  );
}
