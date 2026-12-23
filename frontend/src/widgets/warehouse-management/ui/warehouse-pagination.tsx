import type { WarehouseListResult } from '@/entities/warehouse';
import { Button } from '@/shared/ui/button';
import { NativeSelect, NativeSelectOption } from '@/shared/ui/native-select';

export function WarehousePagination({
  result,
  limit,
  isFetching,
  onPageChange,
  onLimitChange,
}: {
  result?: WarehouseListResult;
  limit: number;
  isFetching: boolean;
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
}) {
  const pages = result
    ? Math.max(1, Math.ceil(result.total / result.limit))
    : 1;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground sm:px-6">
      <span aria-live="polite">
        {result &&
          `Всего: ${result.total}. Страница ${result.page} из ${pages}`}
      </span>
      <div className="flex items-center gap-2">
        <label htmlFor="warehouse-page-size" className="sr-only">
          Строк
        </label>
        <div className="w-32 shrink-0">
          <NativeSelect
            id="warehouse-page-size"
            value={limit}
            onChange={(event) => onLimitChange(Number(event.target.value))}
          >
            <NativeSelectOption value={20}>Строк: 20</NativeSelectOption>
            <NativeSelectOption value={50}>Строк: 50</NativeSelectOption>
            <NativeSelectOption value={100}>Строк: 100</NativeSelectOption>
          </NativeSelect>
        </div>
        {result && (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={isFetching || result.page <= 1}
              onClick={() => onPageChange(result.page - 1)}
            >
              Назад
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={isFetching || result.page >= pages}
              onClick={() => onPageChange(result.page + 1)}
            >
              Далее
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
