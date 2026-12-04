import type { Metadata } from 'next';
import { WarehouseEditorPage } from '@/_pages/warehouse-editor';

export const metadata: Metadata = {
  title: 'Редактор склада | RoboStock',
};

export default async function WarehouseEditorRoute({
  searchParams,
}: {
  searchParams: Promise<{ warehouseId?: string | string[] }>;
}) {
  const { warehouseId } = await searchParams;

  return <WarehouseEditorPage warehouseId={warehouseId} />;
}
