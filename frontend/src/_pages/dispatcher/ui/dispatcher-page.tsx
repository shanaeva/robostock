'use client';
import { z } from 'zod';
import { AppHeader } from '@/widgets/app-header';
import { isWarehouseDemoOwner } from '@/widgets/warehouse-management';
import { warehouseMocksEnabled } from '@/entities/warehouse';
import { Message } from './message';
import { Warehouse } from './warehouse';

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
