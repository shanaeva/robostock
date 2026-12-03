import { z } from 'zod';
import { apiFetch } from '@/shared/api';
import type { WarehouseMapChange } from '../model/map-commands';

export async function saveWarehouseMap(
  id: string,
  changes: WarehouseMapChange[],
) {
  const warehouseId = z.uuid().parse(id);
  await apiFetch<void>(
    `/warehouses/${encodeURIComponent(warehouseId)}/objects`,
    {
      method: 'PATCH',
      body: JSON.stringify({ changes }),
    },
  );
}
