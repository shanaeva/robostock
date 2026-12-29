import { Search } from 'lucide-react';
import { Input } from '@/shared/ui/input';
import { NativeSelect, NativeSelectOption } from '@/shared/ui/native-select';
import type { WarehouseListParams } from '@/entities/warehouse';

export function WarehouseListControls({
  params,
  onChange,
}: {
  params: WarehouseListParams;
  onChange: (patch: Partial<WarehouseListParams>) => void;
}) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center">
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
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="sm:w-56">
          <label htmlFor="warehouse-sort-by" className="sr-only">
            Сортировка
          </label>
          <NativeSelect
            id="warehouse-sort-by"
            value={params.sortBy}
            onChange={(event) =>
              onChange({
                sortBy: event.target.value as WarehouseListParams['sortBy'],
              })
            }
          >
            <NativeSelectOption value="name">
              Сортировка: Название
            </NativeSelectOption>
            <NativeSelectOption value="width">
              Сортировка: Ширина
            </NativeSelectOption>
            <NativeSelectOption value="height">
              Сортировка: Высота
            </NativeSelectOption>
          </NativeSelect>
        </div>
        <div className="sm:w-40">
          <label htmlFor="warehouse-sort-order" className="sr-only">
            Порядок
          </label>
          <NativeSelect
            id="warehouse-sort-order"
            value={params.sortOrder}
            onChange={(event) =>
              onChange({
                sortOrder: event.target
                  .value as WarehouseListParams['sortOrder'],
              })
            }
          >
            <NativeSelectOption value="asc">По возрастанию</NativeSelectOption>
            <NativeSelectOption value="desc">По убыванию</NativeSelectOption>
          </NativeSelect>
        </div>
      </div>
    </div>
  );
}
