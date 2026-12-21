import type { Metadata } from 'next';
import { DispatcherPage } from '@/_pages/dispatcher';

export const metadata: Metadata = { title: 'Диспетчерская | RoboStock' };

export default async function DispatcherRoute({
  searchParams,
}: {
  searchParams: Promise<{ warehouseId?: string | string[] }>;
}) {
  const { warehouseId } = await searchParams;

  return <DispatcherPage warehouseId={warehouseId} />;
}
