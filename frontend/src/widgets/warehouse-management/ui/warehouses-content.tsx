import { useRef, useState, type ReactNode, type MouseEvent } from 'react';
import {
  AlertCircle,
  Info,
  Plus,
  RotateCcw,
  Search,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  getWarehouseErrorMessage,
  defaultWarehouseListParams,
  useWarehouses,
  warehouseMocksEnabled,
  type WarehouseDataSource,
  type WarehouseListParams,
} from '@/entities/warehouse';

import { isWarehouseDemoOwner } from '../model/demo-owner';
import {
  WarehouseActionDialog,
  type WarehouseAction,
} from '@/features/manage-warehouse';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/empty';
import { Spinner } from '@/shared/ui/spinner';
import { WarehouseList } from './warehouse-list';
import { WarehouseListControls } from './warehouse-list-controls';
import { WarehousePagination } from './warehouse-pagination';

export function WarehousesContent({
  api,
  header,
}: {
  api: WarehouseDataSource;
  header?: ReactNode;
}) {
  const [params, setParams] = useState<WarehouseListParams>({
    ...defaultWarehouseListParams,
  });
  const query = useWarehouses(api, params);
  const [action, setAction] = useState<WarehouseAction | null>(null);
  const actionTrigger = useRef<HTMLButtonElement | null>(null);
  const createButton = useRef<HTMLButtonElement | null>(null);
  const warehouses = query.data?.list ?? [];
  const hasFilters = Boolean(params.search.trim());
  const demoOwner = !warehouseMocksEnabled && isWarehouseDemoOwner(api.mode);

  function openAction(
    nextAction: WarehouseAction,
    event: MouseEvent<HTMLButtonElement>,
  ) {
    actionTrigger.current = event.currentTarget;
    toast.dismiss();
    setAction(nextAction);
  }

  function resetFilters() {
    setParams((previous) => ({
      ...previous,
      search: '',
      page: 1,
    }));
  }

  function onMutationSuccess(title: string, description: string) {
    toast.success(title, {
      description,
      closeButton: true,
      onDismiss: restoreFocusFromToast,
    });
    setParams((previous) => ({ ...previous, page: 1 }));
  }

  // onDismiss also fires on programmatic toast.dismiss(); restore focus only
  // when it is inside the toast or already lost, so the dialog keeps it.
  function restoreFocusFromToast() {
    const active = document.activeElement;

    if (
      !active ||
      active === document.body ||
      active.closest('[data-sonner-toaster]')
    ) {
      restoreActionFocus();
    }
  }

  function restoreActionFocus() {
    const trigger = actionTrigger.current;

    if (trigger?.isConnected) {
      trigger.focus();

      if (trigger.ownerDocument.activeElement === trigger) {
        return;
      }
    }

    createButton.current?.focus();
  }

  function renderListContent() {
    if (query.isPending) {
      return (
        <div
          role="status"
          className="flex min-h-64 items-center justify-center gap-3 border-t border-border text-sm text-muted-foreground"
        >
          <Spinner className="size-5" /> Загружаем склады…
        </div>
      );
    }

    if (query.isError) {
      return (
        <Empty role="alert" className="min-h-64 border-t border-border">
          <EmptyHeader>
            <EmptyMedia className="text-destructive [&_svg]:size-7">
              <AlertCircle aria-hidden="true" />
            </EmptyMedia>
            <EmptyDescription>
              {getWarehouseErrorMessage(query.error)}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              onClick={() => {
                void query.refetch();
              }}
            >
              <RotateCcw aria-hidden="true" /> Повторить
            </Button>
          </EmptyContent>
        </Empty>
      );
    }

    if (query.data.total === 0 && !hasFilters) {
      return (
        <Empty className="min-h-72 border-t border-border">
          <EmptyHeader>
            <EmptyMedia className="text-muted-foreground [&_svg]:size-8">
              <WarehouseIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle role="heading" aria-level={2}>
              У вас пока нет складов
            </EmptyTitle>
            <EmptyDescription>Создайте первый склад.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }

    if (warehouses.length === 0) {
      return (
        <Empty className="min-h-64 border-t border-border">
          <EmptyHeader>
            <EmptyMedia className="text-muted-foreground [&_svg]:size-7">
              <Search aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle role="heading" aria-level={2}>
              Ничего не найдено
            </EmptyTitle>
            <EmptyDescription>
              Измените условия поиска или вернитесь на первую страницу.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={resetFilters}>
              Сбросить фильтры
            </Button>
          </EmptyContent>
        </Empty>
      );
    }

    return (
      <WarehouseList
        warehouses={warehouses}
        canOpenEditor={api.mode === 'http'}
        allowInvitations={Boolean(api.invite)}
        demoOwner={demoOwner}
        onAction={openAction}
      />
    );
  }

  return (
    <div
      lang="ru"
      className="min-h-screen flex-1 bg-background font-sans text-foreground"
    >
      {header}

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-7 sm:px-6 sm:py-8">
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Мои склады
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Управляйте складами и доступом к ним
            </p>
          </div>
          <Button
            ref={createButton}
            className="w-full sm:w-auto"
            onClick={(event) => openAction({ type: 'create' }, event)}
          >
            <Plus aria-hidden="true" /> Создать склад
          </Button>
        </div>

        {!demoOwner && (
          <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {warehouseMocksEnabled
              ? 'MSW возвращает готовый список. Поиск и изменения складов на него не влияют.'
              : 'Сведения о правах пока недоступны. Изменение, удаление и приглашения отключены.'}
          </p>
        )}
        {demoOwner && (
          <span id="warehouse-invitations-note" className="sr-only">
            Скоро
          </span>
        )}

        <Card
          role="region"
          aria-label="Список складов"
          aria-busy={query.isFetching}
        >
          <WarehouseListControls
            params={params}
            onChange={(patch) =>
              setParams((previous) => ({ ...previous, ...patch, page: 1 }))
            }
          />

          {renderListContent()}

          <WarehousePagination
            result={query.isError ? undefined : query.data}
            limit={params.limit}
            isFetching={query.isFetching}
            onPageChange={(page) =>
              setParams((previous) => ({ ...previous, page }))
            }
            onLimitChange={(limit) =>
              setParams((previous) => ({ ...previous, limit, page: 1 }))
            }
          />

          <div className="rounded-b-surface border-t border-border bg-muted px-4 py-3 sm:px-5">
            <p
              id="warehouse-screen-note"
              className="text-xs leading-5 text-muted-foreground"
            >
              Редактор и диспетчерская доступны для складов с сервера.
            </p>
          </div>
        </Card>
      </main>

      {action && (
        <WarehouseActionDialog
          key={
            action.type === 'create'
              ? 'create'
              : `${action.type}-${action.warehouse.id}`
          }
          action={action}
          api={api}
          onClose={() => setAction(null)}
          onSuccess={onMutationSuccess}
          onRestoreFocus={restoreActionFocus}
        />
      )}
    </div>
  );
}
