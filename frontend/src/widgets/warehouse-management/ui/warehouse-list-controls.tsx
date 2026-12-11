import { Search } from 'lucide-react';
import { Input } from '@/shared/ui/input';
import type { WarehouseListParams } from '@/entities/warehouse';

const selectClassName =
  'h-9 w-full min-w-0 rounded-field border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring';

export function WarehouseListControls({
  params,
  onChange,
}: {
  params: WarehouseListParams;
  onChange: (patch: Partial<WarehouseListParams>) => void;
}) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-end">
      <div className="relative min-w-0 flex-1">
        <label htmlFor="warehouse-search" className="sr-only">
          Поиск по названию склада
        </label>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id="warehouse-search"
          type="search"
          placeholder="Поиск по названию"
          className="pl-9"
          value={params.search}
          onChange={(event) => onChange({ search: event.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
          Сортировать по
          <select
            aria-label="Поле сортировки"
            className={selectClassName}
            value={params.sortBy}
            onChange={(event) =>
              onChange({
                sortBy: event.target.value as WarehouseListParams['sortBy'],
              })
            }
          >
            <option value="name">Названию</option>
            <option value="width">Ширине</option>
            <option value="height">Высоте</option>
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
          Порядок
          <select
            aria-label="Направление сортировки"
            className={selectClassName}
            value={params.sortOrder}
            onChange={(event) =>
              onChange({
                sortOrder: event.target
                  .value as WarehouseListParams['sortOrder'],
              })
            }
          >
            <option value="asc">По возрастанию</option>
            <option value="desc">По убыванию</option>
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
          Строк на странице
          <select
            aria-label="Строк на странице"
            className={selectClassName}
            value={params.limit}
            onChange={(event) =>
              onChange({ limit: Number(event.target.value) })
            }
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>
    </div>
  );
}
