import type { ReactNode } from 'react';
import Link from 'next/link';
import { CircleAlert, FolderCode } from 'lucide-react';
import { DispatcherMap } from '@/widgets/dispatcher-map';
import { DispatcherMonitoring } from '@/widgets/dispatcher-monitoring';
import { Button } from '@/shared/ui/button';
import type { dispatcherWarehouse } from '../model/dispatcher-warehouse';
import { DispatcherToolbar, type Simulation } from './dispatcher-toolbar';

export function DispatcherContent({
  warehouse,
  simulation,
  warning,
  robotsPanel,
  tasksPanel,
  monitoring,
}: {
  warehouse: ReturnType<typeof dispatcherWarehouse>;
  simulation?: Simulation;
  warning?: 'start' | 'connection';
  robotsPanel?: ReactNode;
  tasksPanel?: ReactNode;
  monitoring?: ReactNode;
}) {
  const { name, map, id } = warehouse;

  const empty = map.robots.length === 0;

  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col">
        <DispatcherToolbar
          name={name}
          simulation={simulation}
          empty={empty}
          disconnected={warning === 'connection'}
        />
        {empty ? (
          <div className="grid flex-1 content-center justify-items-center gap-2 p-6 text-center">
            <FolderCode className="mb-4 size-6" aria-hidden="true" />
            <h2 className="text-lg font-medium">На складе нет роботов</h2>
            <p className="max-w-96 text-sm leading-6 text-neutral-600">
              Добавьте зарядную станцию и поставьте робота рядом с ней в
              редакторе склада.
            </p>
            <Button className="mt-8 w-50" size="sm" asChild>
              <Link href={`/warehouse-editor?warehouseId=${id}`}>
                Открыть редактор
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[16rem_minmax(0,1fr)_20rem] lg:grid-rows-[minmax(0,1fr)]">
            <aside
              aria-label="Роботы"
              className="overflow-y-auto border-t border-border bg-card lg:border-t-0 lg:border-r"
            >
              {robotsPanel ?? (
                <h2 className="flex items-center gap-3 py-[18px] pl-6 font-medium">
                  Роботы
                  <span className="min-w-6 rounded-full bg-muted px-1.5 text-center text-xs leading-5">
                    {map.robots.length}
                  </span>
                </h2>
              )}
            </aside>
            <div className="relative order-first h-[60dvh] min-h-0 lg:order-none lg:h-auto">
              <DispatcherMap {...map} />
              {warning && (
                <div
                  role="alert"
                  className="absolute top-10 left-1/2 flex w-md max-w-[90%] -translate-x-1/2 items-start gap-2 rounded-control border border-border bg-card px-4 py-3 text-sm leading-[21px] text-destructive"
                >
                  <CircleAlert
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {warning === 'start' ? (
                    <div>
                      <p className="font-medium">
                        Не удалось запустить симуляцию
                      </p>
                      Проверьте расположение роботов и доступность платформ в
                      редакторе склада.
                    </div>
                  ) : (
                    <div>
                      <p className="font-medium">Связь потеряна</p>Показаны
                      данные на момент разрыва связи.
                      <br />
                      Восстанавливаем подключение…
                    </div>
                  )}
                </div>
              )}
            </div>
            <aside
              aria-label="Задания"
              className="overflow-y-auto border-t border-border bg-card lg:border-t-0 lg:border-l"
            >
              {tasksPanel ?? (
                <h2 className="py-[18px] pl-5 font-medium">Задания</h2>
              )}
            </aside>
          </div>
        )}
      </main>
      {monitoring ?? <DispatcherMonitoring />}
    </>
  );
}
