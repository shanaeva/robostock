import { WarehouseApiError, type WarehouseDetails } from '@/entities/warehouse';
import { cellKey, type SceneObject } from '@/entities/warehouse-editor';

export function dispatcherWarehouse(warehouse: WarehouseDetails) {
  const objects: SceneObject[] = [];
  const robots: SceneObject[] = [];
  const occupied = new Set<string>();
  const ids = new Set<string>();

  function add(item: SceneObject) {
    const key = cellKey(item);

    if (
      ids.has(item.id) ||
      occupied.has(key) ||
      item.column >= warehouse.width ||
      item.row >= warehouse.height
    ) {
      throw new WarehouseApiError(
        null,
        'Карта склада содержит некорректное расположение объектов.',
      );
    }
    ids.add(item.id);
    occupied.add(key);

    if (item.kind === 'robot') {
      robots.push(item);
    } else {
      objects.push(item);
    }
  }

  for (const { id, x, y, quarterTurns } of warehouse.obstacles) {
    add({ id, column: x, row: y, kind: 'rack', quarterTurns });
  }
  for (const { id, x, y, kind, quarterTurns } of warehouse.platforms) {
    add({ id, column: x, row: y, kind, quarterTurns });
  }
  for (const { id, x, y, name, direction } of warehouse.stations) {
    add({ id, column: x, row: y, kind: 'charger', name, facing: direction });
  }
  for (const { id, x, y, name } of warehouse.robots) {
    add({ id, column: x, row: y, kind: 'robot', name, state: 'idle' });
  }

  return {
    id: warehouse.id,
    name: warehouse.name,
    map: { columns: warehouse.width, rows: warehouse.height, objects, robots },
  };
}
