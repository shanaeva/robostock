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
    { kind: 'charger', facing: 'east', contactSides: [] },
  ]);
  expect(map.robots).toMatchObject([{ column: 11, row: 7, kind: 'robot' }]);
  expect(map.robots[0]).not.toHaveProperty('contactSide');
});

it.each([
  [2, 1, 'north', 'south'],
  [3, 2, 'east', 'west'],
  [2, 3, 'south', 'north'],
  [1, 2, 'west', 'east'],
] as const)('faces the station from (%i, %i)', (x, y, side, contactSide) => {
  const { map } = dispatcherWarehouse({
    ...warehouse,
    stations: [{ ...warehouse.stations[0], x: 2, y: 2 }],
    robots: [{ ...warehouse.robots[0], x, y }],
  });
  expect(map.objects.at(-1)).toMatchObject({ contactSides: [side] });
  expect(map.robots).toMatchObject([{ column: x, row: y, contactSide }]);
});

it('shows both contacts and turns both robots toward the same station', () => {
  const { map } = dispatcherWarehouse({
    ...warehouse,
    stations: [{ ...warehouse.stations[0], x: 2, y: 2 }],
    robots: [
      { id: 'left', name: 'L', x: 1, y: 2 },
      { id: 'right', name: 'R', x: 3, y: 2 },
    ],
  });
  expect(map.objects.at(-1)).toMatchObject({ contactSides: ['east', 'west'] });
  expect(map.robots).toMatchObject([
    { id: 'left', contactSide: 'east' },
    { id: 'right', contactSide: 'west' },
  ]);
});

it('uses editor side priority when a robot touches two stations', () => {
  const { map } = dispatcherWarehouse({
    ...warehouse,
    stations: [
      { ...warehouse.stations[0], id: 'right', x: 4, y: 2 },
      { ...warehouse.stations[0], id: 'left', x: 2, y: 2 },
    ],
    robots: [{ ...warehouse.robots[0], x: 3, y: 2 }],
  });
  expect(map.objects.slice(-2)).toMatchObject([
    { id: 'right', contactSides: [] },
    { id: 'left', contactSides: ['east'] },
  ]);
  expect(map.robots).toMatchObject([{ contactSide: 'west' }]);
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
