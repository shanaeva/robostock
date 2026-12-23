import Link from 'next/link';
import { z } from 'zod';
import { WarehouseEditorContent } from './warehouse-editor-content';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/empty';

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
        <Card className="w-full max-w-md">
          <Empty>
            <EmptyHeader>
              <EmptyMedia className="text-muted-foreground">
                <AlertCircle aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle role="heading" aria-level={1}>
                Редактор склада
              </EmptyTitle>
              <EmptyDescription role="alert">
                {warehouseId
                  ? 'Некорректный идентификатор склада.'
                  : 'Выберите склад из списка.'}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild variant="outline">
                <Link href="/warehouses">
                  <ArrowLeft aria-hidden="true" /> Мои склады
                </Link>
              </Button>
            </EmptyContent>
          </Empty>
        </Card>
      </main>
    );
  }

  return <WarehouseEditorContent key={parsed.data} warehouseId={parsed.data} />;
}
