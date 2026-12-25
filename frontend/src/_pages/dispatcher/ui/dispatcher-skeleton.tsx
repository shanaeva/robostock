import { LoaderCircle } from 'lucide-react';
import { PanelSkeleton } from './panel-skeleton';
import { Placeholder } from './placeholder';

export function DispatcherSkeleton() {
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-card px-4 py-2 sm:px-6">
        <Placeholder className="h-4 w-24 sm:w-32" />
        <div className="flex h-8 flex-1 items-center border-l border-border pl-5">
          <Placeholder className="h-5 w-full max-w-48" />
        </div>
        <div className="flex items-center gap-4 max-lg:basis-full">
          <Placeholder className="h-4 w-24" />
          <Placeholder className="h-8 w-28 lg:w-48" />
          <Placeholder className="size-8" />
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)_20rem] lg:grid-rows-[minmax(0,1fr)]">
        <PanelSkeleton className="lg:border-r" />
        <div className="relative order-first grid h-[60dvh] place-items-center overflow-hidden lg:order-none lg:h-auto">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-size-[32px_32px] bg-center"
          />
          <div
            role="status"
            className="relative flex items-center gap-2 rounded-control border border-border bg-card px-4 py-3 text-sm shadow-sm"
          >
            <LoaderCircle
              aria-hidden="true"
              className="size-5 text-primary motion-safe:animate-spin"
            />
            Загружаем диспетчерскую…
          </div>
          <div className="absolute bottom-6 flex h-10 w-40 items-center justify-between rounded-control border border-border bg-card px-3">
            <Placeholder className="size-4" />
            <Placeholder className="h-3 w-9" />
            <Placeholder className="size-4" />
            <Placeholder className="size-4" />
          </div>
        </div>
        <PanelSkeleton className="lg:border-l" />
      </div>
      <div className="flex h-10 shrink-0 items-center gap-6 border-t border-border bg-card px-4 sm:px-6">
        <Placeholder className="h-3 w-24" />
        <Placeholder className="h-3 w-32" />
        <Placeholder className="h-3 w-36" />
        <Placeholder className="ml-auto size-4 shrink-0" />
      </div>
    </main>
  );
}
