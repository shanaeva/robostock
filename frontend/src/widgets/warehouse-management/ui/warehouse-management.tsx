'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createWarehouseHttpApi,
  warehouseMocksEnabled,
} from '@/entities/warehouse';
import { mockApiOrigin } from '@/shared/api';
import { WarehousesContent } from './warehouses-content';

export function WarehouseManagement({ header }: { header: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnWindowFocus: false,
            staleTime: Infinity,
            networkMode: 'always',
          },
          mutations: { retry: false, networkMode: 'always' },
        },
      }),
  );
  const [api] = useState(() => {
    const client = createWarehouseHttpApi(
      warehouseMocksEnabled
        ? mockApiOrigin
        : process.env.NEXT_PUBLIC_API_BASE_URL,
    );

    return warehouseMocksEnabled
      ? { ...client, mode: 'mock' as const }
      : client;
  });

  return (
    <QueryClientProvider client={queryClient}>
      <WarehousesContent header={header} api={api} />
    </QueryClientProvider>
  );
}
