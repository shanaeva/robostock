import { WarehouseApiError, type WarehouseDetails } from '@/entities/warehouse';
import {
  cellKey,
  neighboringStations,
  type Fixture,
  type WarehouseLayout,
} from '@/entities/warehouse-editor';

export function loadLayout(warehouse: WarehouseDetails): WarehouseLayout {
  const layout = new Map<string, Fixture>();
  const ids = new Set<string>();
  const occupied = new Set<string>();
  const invalid = () =>
    new WarehouseApiError(
      null,
      'Карта склада содержит некорректное расположение объектов.',
    );

  function reserve(object: { id: string; x: number; y: number }) {
    const cell = { column: object.x, row: object.y };
    const key = cellKey(cell);

    if (
      ids.has(object.id) ||
      occupied.has(key) ||
      object.x >= warehouse.width ||
      object.y >= warehouse.height ||
      object.x < 0 ||
      object.y < 0
    ) {
      throw invalid();
    }
    ids.add(object.id);
    occupied.add(key);

    return cell;
  }

  for (const object of warehouse.obstacles) {
    const cell = reserve(object);
    layout.set(cellKey(cell), {
      ...cell,
      id: object.id,
      kind: 'rack',
      quarterTurns: object.quarterTurns,
    });
  }
  for (const object of warehouse.platforms) {
    const cell = reserve(object);
    layout.set(cellKey(cell), {
      ...cell,
      id: object.id,
      kind: object.kind,
      quarterTurns: object.quarterTurns,
    });
  }
  for (const object of warehouse.stations) {
    const cell = reserve(object);
    layout.set(cellKey(cell), {
      ...cell,
      id: object.id,
      name: object.name,
      kind: 'charger',
      facing: object.direction,
      robots: {},
    });
  }
  for (const object of warehouse.robots) {
    const cell = reserve(object);
    // The API has no stationId. Use the existing fixed side order to assign
    // a robot touching several stations deterministically, without duplicating it.
    const neighbor = neighboringStations(layout, cell)[0];

    if (!neighbor) {
      throw invalid();
    }
    const { key, station, side } = neighbor;
    layout.set(key, {
      ...station,
      robots: {
        ...station.robots,
        [side]: { id: object.id, name: object.name, state: 'idle' },
      },
    });
  }

  return layout;
}
