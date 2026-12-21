import Link from 'next/link';
import {
  ArrowLeft,
  CirclePlay,
  Ellipsis,
  Pause,
  Play,
  Square,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';

const labels = {
  ready: 'Готов к запуску',
  running: 'Запущена',
  paused: 'На паузе',
  stopped: 'Остановлена',
};
export type Simulation =
  | { status: 'ready' | 'stopped' }
  | { status: 'running' | 'paused'; tick: number };

export function DispatcherToolbar({
  name,
  simulation = { status: 'ready' },
  empty,
  disconnected,
}: {
  name: string;
  simulation?: Simulation;
  empty?: boolean;
  disconnected?: boolean;
}) {
  const { status } = simulation;

  return (
    <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-card px-4 py-2 sm:px-6">
      <Button
        asChild
        className="justify-start px-0 text-foreground sm:w-[126px]"
        variant="ghost"
        size="sm"
      >
        <Link href="/warehouses">
          <ArrowLeft aria-hidden="true" />
          Мои склады
        </Link>
      </Button>
      <h1
        title={name}
        className="min-w-0 flex-1 truncate border-l border-border pl-5 text-lg leading-5 font-medium"
      >
        {name}
      </h1>
      {!disconnected && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-2',
            !empty && 'max-lg:basis-full',
          )}
        >
          {!empty && (
            <>
              <span
                className={cn(
                  'inline-flex items-center gap-2 text-sm text-neutral-600 lg:min-w-[9.5rem]',
                  'tick' in simulation && 'max-sm:grow',
                  status === 'running' && 'text-green-700 lg:min-w-28',
                  status === 'paused' && 'text-amber-800 lg:min-w-22',
                )}
              >
                {status === 'running' && (
                  <CirclePlay className="size-4" aria-hidden="true" />
                )}
                {labels[status]}
              </span>
              {'tick' in simulation ? (
                <>
                  <span className="border-l border-border px-4 text-sm tabular-nums text-neutral-600 lg:w-[102px]">
                    Тик {simulation.tick}
                  </span>
                  <div className="flex items-center gap-2 max-sm:order-last max-sm:basis-full">
                    <Button
                      className={cn(
                        'disabled:opacity-100',
                        status === 'paused'
                          ? 'lg:w-38'
                          : 'bg-muted text-foreground',
                      )}
                      size="sm"
                      disabled
                    >
                      {status === 'running' ? (
                        <>
                          <Pause fill="currentColor" />
                          Пауза
                        </>
                      ) : (
                        <>
                          <Play />
                          Продолжить
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      className="bg-red-50 disabled:opacity-100"
                      disabled
                    >
                      <Square fill="currentColor" />
                      Остановить
                    </Button>
                  </div>
                </>
              ) : (
                <Button
                  size="sm"
                  className="lg:w-[198px] disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-100"
                  title="Запуск симуляции пока недоступен"
                  disabled
                >
                  <Play />
                  {status === 'stopped' ? 'Новый запуск' : 'Запустить'}
                </Button>
              )}
            </>
          )}
          <Button
            className="size-8 text-foreground disabled:opacity-100 sm:ml-8 sm:-mr-2"
            disabled
            variant="ghost"
            size="icon"
            aria-label="Другие действия"
          >
            <Ellipsis />
          </Button>
        </div>
      )}
    </div>
  );
}
