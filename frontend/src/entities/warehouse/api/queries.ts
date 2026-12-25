import { getWarehouseDetails } from './details';
import type { WarehouseDetails } from '../model/api-contract';
import { useQuery } from '@tanstack/react-query';
import type { WarehouseDataSource, WarehouseListParams } from './types';

export const warehousesQueryKey = ['warehouses'] as const;

export function useWarehouses(
  api: WarehouseDataSource,
  params: WarehouseListParams,
) {
  const normalized = { ...params, search: params.search.trim() };

  return useQuery({
    queryKey: [...warehousesQueryKey, api.mode, normalized],
    queryFn: ({ signal }) => api.list(normalized, signal),
  });
}

export function useWarehouseDetails<T>(
  warehouseId: string,
  select: (warehouse: WarehouseDetails) => T,
) {
  return useQuery({
    queryKey: [...warehousesQueryKey, 'details', warehouseId],
    queryFn: ({ signal }) => getWarehouseDetails(warehouseId, signal),
    select,
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}
