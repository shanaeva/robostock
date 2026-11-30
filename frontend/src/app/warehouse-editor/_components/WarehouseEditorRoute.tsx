'use client';

import Link from 'next/link';
import { ToastContainer } from 'react-toastify';
import { useQuery } from '@tanstack/react-query';
import {
  getWarehouseDetails,
  getWarehouseErrorMessage,
  type WarehouseDetails,
} from '@/entities/warehouse';
import { WarehouseEditor } from './warehouse-editor/WarehouseEditor';
import { loadLayout } from './warehouse-editor/loadLayout';
import { useMapSaving, MAP_SAVE_ERROR } from './warehouse-editor/useMapSaving';

function editorSnapshot(warehouse: WarehouseDetails) {
  return { warehouse, layout: loadLayout(warehouse) };
}

export function WarehouseEditorRoute({ warehouseId }: { warehouseId: string }) {
  return <WarehouseEditorSession key={warehouseId} warehouseId={warehouseId} />;
}

function WarehouseEditorSession({ warehouseId }: { warehouseId: string }) {
  const saving = useMapSaving(warehouseId);
  let saveMessage = 'Все изменения сохранены';

  if (saving.state.status === 'paused') {
    saveMessage = MAP_SAVE_ERROR;
  } else if (saving.state.pendingActions) {
    saveMessage = `Сохраняем изменения… (${saving.state.pendingActions})`;
  }
  const query = useQuery({
    queryKey: ['warehouses', 'details', warehouseId],
    queryFn: ({ signal }) => getWarehouseDetails(warehouseId, signal),
    select: editorSnapshot,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  return (
    <main lang="ru" className="flex h-dvh flex-col text-zinc-900">
      <header className="flex flex-wrap items-center gap-4 border-b border-zinc-200 px-6 py-4">
        <Link
          href="/warehouses"
          className="text-sm text-blue-700 underline"
          onNavigate={(event) => {
            if (!saving.confirmLeave()) {
              event.preventDefault();
            }
          }}
        >
          Мои склады
        </Link>
        <h1 className="text-xl font-semibold">
          {query.data?.warehouse.name ?? 'Редактор склада'}
        </h1>
        {query.data && (
          <span className="text-sm text-zinc-600">
            {query.data.warehouse.width} × {query.data.warehouse.height}
          </span>
        )}
      </header>
      {query.isError && (
        <div className="space-y-3 p-6">
          <p role="alert">{getWarehouseErrorMessage(query.error)}</p>
          <button
            type="button"
            className="rounded border px-4 py-2"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? 'Загрузка…' : 'Повторить загрузку'}
          </button>
        </div>
      )}
      {!query.isError && query.data && (
        <>
          <p
            role="status"
            className="border-b bg-amber-50 px-6 py-2 text-sm text-amber-900"
          >
            {saveMessage}
          </p>
          <WarehouseEditor
            key={warehouseId}
            columns={query.data.warehouse.width}
            rows={query.data.warehouse.height}
            initialLayout={query.data.layout}
            onCommit={saving.enqueue}
          />
        </>
      )}
      {!query.isError && !query.data && (
        <p role="status" className="p-6">
          Загружаем карту склада…
        </p>
      )}
      <ToastContainer position="bottom-right" />
    </main>
  );
}
