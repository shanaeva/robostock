'use client';
import Link from 'next/link';
import { z } from 'zod';
import { AppHeader } from '@/widgets/app-header';
import { isWarehouseDemoOwner } from '@/widgets/warehouse-management';
import {
  getWarehouseErrorMessage,
  useWarehouseDetails,
  warehouseMocksEnabled,
} from '@/entities/warehouse';
import { Button } from '@/shared/ui/button';
import { dispatcherWarehouse } from '../model/dispatcher-warehouse';
import { DispatcherContent } from './dispatcher-content';

export function DispatcherPage({
  warehouseId,
}: {
  warehouseId?: string | string[];
}) {
  const parsed = z.uuid().safeParse(warehouseId);

  return (
    <div
      lang="ru"
      className="flex min-h-dvh min-w-0 flex-col bg-background text-foreground lg:h-dvh"
    >
      <AppHeader
        demoOwner={!warehouseMocksEnabled && isWarehouseDemoOwner('http')}
      />
      {parsed.success ? (
        <Warehouse key={parsed.data} id={parsed.data} />
      ) : (
        <Message text="Выберите склад для открытия диспетчерской." />
      )}
    </div>
  );
}

function Warehouse({ id }: { id: string }) {
  const query = useWarehouseDetails(id, dispatcherWarehouse);

  if (query.isPending) {
    return (
      <main
        role="status"
        className="flex flex-1 flex-col gap-2 p-2 motion-safe:animate-pulse"
      >
        <span className="sr-only">Загружаем диспетчерскую…</span>
        <div className="h-14 rounded-field bg-muted" />
        <div className="grid flex-1 gap-2 lg:grid-cols-[16rem_1fr_20rem]">
          <div className="bg-muted" />
          <div className="bg-muted" />
          <div className="bg-muted" />
        </div>
        <div className="h-10 bg-muted" />
      </main>
    );
  }

  if (query.isError) {
    return (
      <Message
        text={getWarehouseErrorMessage(query.error)}
        retry={() => void query.refetch()}
      />
    );
  }

  return <DispatcherContent warehouse={query.data} />;
}

function Message({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <main className="grid flex-1 content-center justify-items-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Диспетчерская</h1>
      <p role="alert">{text}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild variant="outline">
          <Link href="/warehouses">Мои склады</Link>
        </Button>
        {retry && <Button onClick={retry}>Повторить загрузку</Button>}
      </div>
    </main>
  );
}
