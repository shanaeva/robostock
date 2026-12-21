import { expect, it } from 'vitest';
import type { WarehouseDetails } from '@/entities/warehouse';
import { dispatcherWarehouse } from './dispatcher-warehouse';

const warehouse: WarehouseDetails = {
  id: 'w',
  name: 'Склад',
  width: 12,
  height: 8,
  obstacles: [{ id: 'rack', x: 0, y: 0, quarterTurns: 1 }],
  stations: [{ id: 'base', x: 4, y: 3, direction: 'east', name: 'База' }],
  platforms: [{ id: 'in', x: 2, y: 0, kind: 'receiving', quarterTurns: 3 }],
  robots: [{ id: 'r', x: 11, y: 7, name: 'R' }],
};

it('preserves orientation and free robot coordinates', () => {
  const { map } = dispatcherWarehouse(warehouse);
  expect(map.objects).toMatchObject([
    { kind: 'rack', quarterTurns: 1 },
    { kind: 'receiving', quarterTurns: 3 },
    { kind: 'charger', facing: 'east' },
  ]);
  expect(map.robots).toMatchObject([{ column: 11, row: 7, kind: 'robot' }]);
});
it.each([
  { x: 12, y: 0 },
  { x: 0, y: 0 },
  { x: 3, y: 4, id: 'base' },
])('rejects invalid placement %#', (patch) => {
  expect(() =>
    dispatcherWarehouse({
      ...warehouse,
      robots: [{ ...warehouse.robots[0], ...patch }],
    }),
  ).toThrow('некорректное расположение');
});
