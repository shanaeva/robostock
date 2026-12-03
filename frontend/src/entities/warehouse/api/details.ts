import { z } from 'zod';
import { apiFetch, ApiError } from '@/shared/api';
import { warehouseDetailsSchema } from '../model/api-contract';
import { WarehouseApiError, getHttpErrorMessage } from './errors';

export async function getWarehouseDetails(id: string, signal?: AbortSignal) {
  const warehouseId = z.uuid().parse(id);
  let body: unknown;
  try {
    body = await apiFetch<unknown>(
      `/warehouses/${encodeURIComponent(warehouseId)}`,
      { signal, cache: 'no-store' },
    );
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }

    if (error instanceof ApiError) {
      throw new WarehouseApiError(
        error.status,
        getHttpErrorMessage(error.status),
      );
    }
    throw new WarehouseApiError(
      null,
      'Не удалось загрузить склад. Проверьте соединение и повторите попытку.',
    );
  }
  const parsed = warehouseDetailsSchema.safeParse(body);

  if (!parsed.success || parsed.data.id !== warehouseId) {
    throw new WarehouseApiError(
      null,
      'Сервер вернул некорректные данные склада.',
    );
  }

  return parsed.data;
}
