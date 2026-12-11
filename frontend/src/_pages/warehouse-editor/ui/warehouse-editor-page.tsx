import Link from 'next/link';
import { z } from 'zod';
import { WarehouseEditorContent } from './warehouse-editor-content';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function WarehouseEditorPage({
  warehouseId,
}: {
  warehouseId?: string | string[];
}) {
  const parsed = z.uuid().safeParse(warehouseId);

  if (!parsed.success) {
    return (
      <main
        lang="ru"
        className="grid min-h-dvh place-items-center bg-background p-4 text-foreground"
      >
        <div className="grid w-full max-w-md justify-items-center gap-4 rounded-surface border border-border bg-card p-6 text-center">
          <AlertCircle
            className="size-6 text-muted-foreground"
            aria-hidden="true"
          />
          <h1 className="text-lg font-semibold">Редактор склада</h1>
          <p role="alert" className="text-sm text-muted-foreground">
            {warehouseId
              ? 'Некорректный идентификатор склада.'
              : 'Выберите склад из списка.'}
          </p>
          <Button asChild variant="outline">
            <Link href="/warehouses">
              <ArrowLeft aria-hidden="true" /> Мои склады
            </Link>
          </Button>
        </div>
      </main>
    );
  }

  return <WarehouseEditorContent key={parsed.data} warehouseId={parsed.data} />;
}
