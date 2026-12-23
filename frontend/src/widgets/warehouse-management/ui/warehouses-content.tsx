import { useRef, useState, type MouseEvent } from 'react';
import {
  AlertCircle,
  Box,
  Info,
  Plus,
  RotateCcw,
  Search,
  User,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  getWarehouseErrorMessage,
  defaultWarehouseListParams,
  useWarehouses,
  warehouseMocksEnabled,
  type WarehouseDataSource,
  type WarehouseListParams,
} from '@/entities/warehouse';
import { useGetMe } from '@/entities/user';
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

export function WarehousesContent({ api }: { api: WarehouseDataSource }) {
  const { data: meData } = useGetMe();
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
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex min-h-14 items-center gap-3 px-4 sm:px-6">
          <Link
            href="/warehouses"
            className="flex items-center gap-2 rounded-control text-primary transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="flex size-8 items-center justify-center rounded-field bg-primary text-primary-foreground">
              <Box className="size-5" aria-hidden="true" />
            </span>
            <span className="text-xl font-semibold tracking-tight sm:text-2xl">
              RoboStock
            </span>
          </Link>
          <Link
            href="/warehouses"
            className="hidden rounded-sm border-l border-border pl-4 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:inline"
          >
            Управление складами
          </Link>
          <div className="ml-auto flex items-center gap-3">
            {demoOwner && (
              <Badge
                variant="secondary"
                tabIndex={0}
                aria-describedby="warehouse-test-mode-note"
                className="group relative overflow-visible"
              >
                Тестовый режим
                <span
                  id="warehouse-test-mode-note"
                  role="tooltip"
                  className="pointer-events-none absolute right-0 top-full z-20 mt-2 hidden w-52 rounded-md bg-inverse px-3 py-2 text-left text-xs font-normal leading-5 text-inverse-foreground shadow-lg group-hover:block group-focus:block"
                >
                  Реальные права пока не подключены
                </span>
              </Badge>
            )}
            {meData?.user && (
              <Button variant="outline" size="sm" asChild>
                <Link
                  href="/profile"
                  aria-label={`Профиль — ${meData.user.name}`}
                >
                  <User aria-hidden="true" />
                  <span className="hidden max-w-32 truncate sm:inline">
                    {meData.user.name}
                  </span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-7 sm:px-6 sm:py-8">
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
              Редактор открывает склады с сервера. Сохранение изменений карты
              пока не подключено.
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
