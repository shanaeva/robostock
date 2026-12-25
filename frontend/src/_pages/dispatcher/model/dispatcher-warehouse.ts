import { WarehouseApiError, type WarehouseDetails } from '@/entities/warehouse';
import {
  cellKey,
  neighboringStations,
  OPPOSITE_SIDE,
  stationElement,
  type ChargingStation,
  type GridCell,
  type SceneObject,
} from '@/entities/warehouse-editor';

export function dispatcherWarehouse(warehouse: WarehouseDetails) {
  const objects: SceneObject[] = [];
  const robots: SceneObject[] = [];
  const stations = new Map<string, ChargingStation>();
  const occupied = new Set<string>();
  const ids = new Set<string>();

  function reserve(item: GridCell & { id: string }) {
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

    return key;
  }

  function add(item: SceneObject) {
    reserve(item);
    objects.push(item);
  }

  for (const { id, x, y, quarterTurns } of warehouse.obstacles) {
    add({ id, column: x, row: y, kind: 'rack', quarterTurns });
  }
  for (const { id, x, y, kind, quarterTurns } of warehouse.platforms) {
    add({ id, column: x, row: y, kind, quarterTurns });
  }
  for (const { id, x, y, name, direction } of warehouse.stations) {
    const station: ChargingStation = {
      id,
      column: x,
      row: y,
      kind: 'charger',
      name,
      facing: direction,
      robots: {},
    };
    stations.set(reserve(station), station);
  }
  for (const { id, x, y, name } of warehouse.robots) {
    const robot: SceneObject = {
      id,
      column: x,
      row: y,
      kind: 'robot',
      name,
      state: 'idle',
    };
    reserve(robot);
    const neighbor = neighboringStations(stations, robot)[0];

    if (neighbor) {
      const { station, side } = neighbor;
      station.robots[side] = { id, name, state: robot.state };
      robot.contactSide = OPPOSITE_SIDE[side];
    }
    robots.push(robot);
  }
  for (const station of stations.values()) {
    objects.push(stationElement(station));
  }

  return {
    id: warehouse.id,
    name: warehouse.name,
    map: { columns: warehouse.width, rows: warehouse.height, objects, robots },
  };
}
