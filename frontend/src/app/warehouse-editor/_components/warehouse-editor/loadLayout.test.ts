import { describe, expect, it } from 'vitest';
import type { WarehouseDetails } from '@/entities/warehouse';
import { loadLayout } from './loadLayout';
import { getSceneObjects } from './layoutModel';
import {
  applyLayoutChange,
  planObjectRemoval,
  planObjectRotation,
  planPlacement,
} from './layout';
import type { SceneObject } from './types';

const warehouse: WarehouseDetails = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Склад',
  width: 12,
  height: 8,
  obstacles: [
    { id: '11111111-1111-4111-8111-111111111111', x: 1, y: 1, quarterTurns: 2 },
  ],
  platforms: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      kind: 'receiving',
      x: 2,
      y: 1,
      quarterTurns: 3,
    },
  ],
  stations: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Зарядка',
      x: 5,
      y: 4,
      direction: 'east',
    },
  ],
  robots: [
    { id: '44444444-4444-4444-8444-444444444444', name: 'Робот 1', x: 5, y: 5 },
  ],
};
const grid = { columns: warehouse.width, rows: warehouse.height };

describe('loading and editing persistent objects', () => {
  it('preserves IDs, names, positions and orientation without changing the response', () => {
    const before = structuredClone(warehouse);
    const objects = getSceneObjects(loadLayout(warehouse));
    expect([...objects.values()]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: warehouse.obstacles[0].id,
          kind: 'rack',
          column: 1,
          row: 1,
          quarterTurns: 2,
        }),
        expect.objectContaining({
          id: warehouse.platforms[0].id,
          kind: 'receiving',
          quarterTurns: 3,
        }),
        expect.objectContaining({
          id: warehouse.stations[0].id,
          name: 'Зарядка',
          kind: 'charger',
          facing: 'east',
        }),
        expect.objectContaining({
          id: warehouse.robots[0].id,
          name: 'Робот 1',
          kind: 'robot',
          column: 5,
          row: 5,
        }),
      ]),
    );
    expect(objects.size).toBe(4);
    expect(warehouse).toEqual(before);
  });

  it('keeps station and robot IDs when translating and rotating the group', () => {
    let layout = loadLayout(warehouse);
    const station = getSceneObjects(layout).get('5,4') as SceneObject;
    layout = applyLayoutChange(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element: station, originKey: '5,4' },
        { column: 7, row: 4 },
      ),
    );
    layout = applyLayoutChange(
      layout,
      planObjectRotation(layout, getSceneObjects(layout), grid, '7,4'),
    );
    const objects = getSceneObjects(layout);
    expect(objects.get('7,4')).toMatchObject({
      id: station.id,
      name: 'Зарядка',
      facing: 'south',
    });
    expect(objects.get('6,4')).toMatchObject({
      id: warehouse.robots[0].id,
      name: 'Робот 1',
    });
  });

  it('preserves robot identity when reassigned to another station and deletes only that robot', () => {
    const data = {
      ...warehouse,
      stations: [
        ...warehouse.stations,
        {
          id: '55555555-5555-4555-8555-555555555555',
          name: 'S2',
          x: 9,
          y: 4,
          direction: 'north' as const,
        },
      ],
    };
    let layout = loadLayout(data);
    const robot = getSceneObjects(layout).get('5,5') as SceneObject;
    layout = applyLayoutChange(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element: robot, originKey: '5,5' },
        { column: 9, row: 5 },
      ),
    );
    expect(getSceneObjects(layout).get('9,5')).toMatchObject({
      id: robot.id,
      name: 'Робот 1',
    });
    layout = applyLayoutChange(
      layout,
      planObjectRemoval(layout, getSceneObjects(layout), '9,5'),
    );
    expect(
      [...getSceneObjects(layout).values()].map((o) => o.id),
    ).not.toContain(robot.id);
    expect(getSceneObjects(layout).size).toBe(4);
  });

  it('assigns a robot touching two stations only once, regardless of response ordering', () => {
    const stations = [
      ...warehouse.stations,
      {
        id: '55555555-5555-4555-8555-555555555555',
        name: 'S2',
        x: 6,
        y: 5,
        direction: 'north' as const,
      },
    ];
    const first = loadLayout({ ...warehouse, stations });
    const second = loadLayout({
      ...warehouse,
      stations: [...stations].reverse(),
    });
    expect([...first].sort()).toEqual([...second].sort());
    expect(
      [...getSceneObjects(first).values()].filter((o) => o.kind === 'robot'),
    ).toHaveLength(1);
  });

  it('uses the supplied UUID for a new object and retains it on rotation and movement', () => {
    let layout = loadLayout(warehouse);
    const object: SceneObject = {
      id: '66666666-6666-4666-8666-666666666666',
      kind: 'shipping',
      column: 0,
      row: 0,
    };
    layout = applyLayoutChange(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element: object, originKey: null },
        { column: 3, row: 2 },
      ),
    );
    layout = applyLayoutChange(
      layout,
      planObjectRotation(layout, getSceneObjects(layout), grid, '3,2'),
    );
    const placed = getSceneObjects(layout).get('3,2') as SceneObject;
    layout = applyLayoutChange(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element: placed, originKey: '3,2' },
        { column: 4, row: 2 },
      ),
    );
    expect(getSceneObjects(layout).get('4,2')).toMatchObject({
      id: object.id,
      quarterTurns: 1,
    });
  });

  it.each([
    { ...warehouse, robots: [{ ...warehouse.robots[0], x: 0, y: 0 }] },
    { ...warehouse, obstacles: [{ ...warehouse.obstacles[0], x: 12 }] },
    { ...warehouse, platforms: [{ ...warehouse.platforms[0], x: 1 }] },
    {
      ...warehouse,
      robots: [{ ...warehouse.robots[0], id: warehouse.stations[0].id }],
    },
  ])('rejects inconsistent maps instead of hiding objects (%#)', (data) => {
    expect(() => loadLayout(data)).toThrow('некорректное расположение');
  });
});
