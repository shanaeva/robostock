'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Box,
  CircleCheck,
  LoaderCircle,
} from 'lucide-react';
import {
  getWarehouseDetails,
  getWarehouseErrorMessage,
  type WarehouseDetails,
} from '@/entities/warehouse';
import { WarehouseEditor } from '@/widgets/warehouse-editor';
import { loadLayout } from '../model/loadLayout';
import { useMapSaving, MAP_SAVE_ERROR } from '@/features/save-warehouse-map';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from '@/shared/ui/empty';
import { Spinner } from '@/shared/ui/spinner';
import { cn } from '@/shared/lib/utils';

function editorSnapshot(warehouse: WarehouseDetails) {
  return { warehouse, layout: loadLayout(warehouse) };
}

export function WarehouseEditorContent({
  warehouseId,
}: {
  warehouseId: string;
}) {
  return <WarehouseEditorSession key={warehouseId} warehouseId={warehouseId} />;
}

function WarehouseEditorSession({ warehouseId }: { warehouseId: string }) {
  const saving = useMapSaving(warehouseId);
  const paused = saving.state.status === 'paused';
  const pending = saving.state.pendingActions;
  const ProgressIcon = pending ? LoaderCircle : CircleCheck;
  const SaveIcon = paused ? AlertCircle : ProgressIcon;
  const progressMessage = pending
    ? `Сохраняем изменения… (${pending})`
    : 'Все изменения сохранены';
  const query = useQuery({
    queryKey: ['warehouses', 'details', warehouseId],
    queryFn: ({ signal }) => getWarehouseDetails(warehouseId, signal),
    select: editorSnapshot,
    retry: false,
    staleTime: Infinity,
    refetchOnMount: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // The editor initializes its local layout only once per session.
  const snapshot =
    query.isFetchedAfterMount && query.isSuccess ? query.data : undefined;

  return (
    <div
      lang="ru"
      className="flex min-h-dvh flex-col bg-background font-sans text-foreground lg:h-dvh"
    >
      <header className="flex min-h-14 items-center gap-4 border-b border-border bg-card px-4 sm:px-6">
        <span className="flex items-center gap-2 text-xl font-semibold tracking-tight text-primary sm:text-2xl">
          <span className="grid size-8 place-items-center rounded-field bg-primary text-primary-foreground">
            <Box className="size-5" aria-hidden="true" />
          </span>
          RoboStock
        </span>
        <span className="hidden border-l border-border pl-4 text-xs text-muted-foreground sm:inline">
          Управление складами
        </span>
      </header>
      <main className="flex min-h-0 flex-1 flex-col gap-4 px-4 pt-3 pb-4 sm:px-6 lg:gap-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button asChild variant="ghost" size="sm">
            <Link
              href="/warehouses"
              onNavigate={(event) => {
                if (!saving.confirmLeave()) {
                  event.preventDefault();
                }
              }}
            >
              <ArrowLeft aria-hidden="true" /> Мои склады
            </Link>
          </Button>
          <h1 className="min-w-0 max-w-full text-lg font-semibold [overflow-wrap:anywhere] sm:border-l sm:border-border sm:pl-3">
            {snapshot?.warehouse.name ?? 'Редактор склада'}
          </h1>
          {snapshot && (
            <>
              <Badge variant="outline">
                {snapshot.warehouse.width} × {snapshot.warehouse.height} клеток
              </Badge>
              <p
                role="status"
                className={cn(
                  'flex min-w-0 items-start gap-2 text-sm text-muted-foreground sm:ml-auto',
                  paused &&
                    'basis-full rounded-field border border-warning-border bg-warning-surface px-3 py-2 text-warning',
                )}
              >
                <SaveIcon
                  className={cn(
                    'size-4 shrink-0',
                    !paused &&
                      pending > 0 &&
                      'animate-spin motion-reduce:animate-none',
                  )}
                  aria-hidden="true"
                />
                {paused ? MAP_SAVE_ERROR : progressMessage}
              </p>
            </>
          )}
        </div>
        {query.isError && (
          <Card>
            <Empty className="min-h-64">
              <EmptyHeader>
                <EmptyMedia className="text-destructive">
                  <AlertCircle aria-hidden="true" />
                </EmptyMedia>
                <EmptyDescription role="alert" className="text-foreground">
                  {getWarehouseErrorMessage(query.error)}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  variant="outline"
                  disabled={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  {query.isFetching ? 'Загрузка…' : 'Повторить загрузку'}
                </Button>
              </EmptyContent>
            </Empty>
          </Card>
        )}
        {snapshot && (
          <WarehouseEditor
            key={warehouseId}
            columns={snapshot.warehouse.width}
            rows={snapshot.warehouse.height}
            initialLayout={snapshot.layout}
            onCommit={saving.enqueue}
          />
        )}
        {!query.isError && !snapshot && (
          <Card
            role="status"
            className="flex min-h-64 flex-row items-center justify-center gap-2 p-6 text-sm text-muted-foreground"
          >
            <Spinner className="size-5" />
            Загружаем карту склада…
          </Card>
        )}
      </main>
    </div>
  );
}
