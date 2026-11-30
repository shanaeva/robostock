import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { WarehouseEditorRoute } from './_components/WarehouseEditorRoute';

export const metadata: Metadata = {
  title: 'Редактор склада | RoboStock',
};

export default async function WarehouseEditorPage({
  searchParams,
}: {
  searchParams: Promise<{ warehouseId?: string | string[] }>;
}) {
  const { warehouseId } = await searchParams;
  const parsed = z.uuid().safeParse(warehouseId);

  if (!parsed.success) {
    return (
      <main lang="ru" className="space-y-4 p-6 text-zinc-900">
        <h1 className="text-xl font-semibold">Редактор склада</h1>
        <p role="alert">
          {warehouseId
            ? 'Некорректный идентификатор склада.'
            : 'Выберите склад из списка.'}
        </p>
        <Link href="/warehouses" className="text-blue-700 underline">
          Мои склады
        </Link>
      </main>
    );
  }

  return <WarehouseEditorRoute key={parsed.data} warehouseId={parsed.data} />;
}
