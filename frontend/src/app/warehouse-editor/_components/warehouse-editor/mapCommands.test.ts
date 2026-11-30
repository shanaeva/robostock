import { describe, expect, it } from 'vitest';
// Test-only imports: validate the actual wire contract and server rules without
// coupling the browser bundle to backend code.
import { batchObjectChangesSchema } from '../../../../../../backend/src/modules/warehouse-map/warehouse-map.schemas';
import {
  validateObjectChanges,
  type MapObjectType,
} from '../../../../../../backend/src/modules/warehouse-map/warehouse-map.validator';
import { mapCommandsForChange } from './mapCommands';
import {
  applyLayoutChange,
  planObjectRemoval,
  planObjectRotation,
  planPlacement,
  type LayoutChange,
} from './layout';
import {
  getSceneObjects,
  type ChargingStation,
  type Fixture,
  type WarehouseLayout,
} from './layoutModel';
import type { SceneObject } from './types';
import type { WarehouseMapChange } from '@/entities/warehouse';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const grid = { columns: 20, rows: 20 };
const charger: ChargingStation = {
  id: id(1),
  name: 'Зарядка A',
  kind: 'charger',
  column: 5,
  row: 5,
  facing: 'north',
  robots: {},
};
const stationMap = (robots: ChargingStation['robots'] = {}): WarehouseLayout =>
  new Map([['5,5', { ...charger, robots }]]);
const robot = (n: number) => ({
  id: id(n),
  name: `R-${n}`,
  state: 'idle' as const,
});
const kindToType: Record<SceneObject['kind'], MapObjectType> = {
  rack: 'obstacle',
  charger: 'station',
  robot: 'robot',
  receiving: 'receiving',
  shipping: 'shipping',
};

function check(
  layout: WarehouseLayout,
  change: LayoutChange | null,
  expected: WarehouseMapChange[],
) {
  const before = structuredClone(layout);
  const commands = mapCommandsForChange(layout, change);
  expect(commands).toEqual(expected);
  expect(layout).toEqual(before);

  if (commands.length) {
    const parsed = batchObjectChangesSchema.parse({ changes: commands });
    const objects = [...getSceneObjects(layout).values()].map((object) => ({
      id: object.id,
      objectType: kindToType[object.kind],
      x: object.column,
      y: object.row,
    }));
    expect(
      validateObjectChanges({ width: 20, height: 20, objects }, parsed.changes),
    ).toMatchObject({ valid: true });
  }

  return applyLayoutChange(layout, change);
}

describe('editor action to API commands', () => {
  it.each([
    ['rack', 'obstacle'],
    ['receiving', 'receiving'],
    ['shipping', 'shipping'],
  ] as const)(
    'creates, rotates, moves and deletes a %s without replacing its UUID',
    (kind, objectType) => {
      let layout: WarehouseLayout = new Map();
      const element: SceneObject = {
        id: id(2),
        kind,
        column: 0,
        row: 0,
        quarterTurns: 2,
      };
      layout = check(
        layout,
        planPlacement(
          layout,
          getSceneObjects(layout),
          grid,
          { element, originKey: null },
          { column: 2, row: 3 },
        ),
        [
          {
            type: 'create',
            objectId: id(2),
            objectType,
            x: 2,
            y: 3,
            quarterTurns: 2,
          },
        ],
      );
      layout = check(
        layout,
        planObjectRotation(layout, getSceneObjects(layout), grid, '2,3'),
        [{ type: 'rotate', objectId: id(2), objectType, quarterTurns: 3 }],
      );
      const placed = getSceneObjects(layout).get('2,3') as SceneObject;
      layout = check(
        layout,
        planPlacement(
          layout,
          getSceneObjects(layout),
          grid,
          { element: placed, originKey: '2,3' },
          { column: 4, row: 3 },
        ),
        [{ type: 'move', objectId: id(2), objectType, x: 4, y: 3 }],
      );
      layout = check(
        layout,
        planObjectRemoval(layout, getSceneObjects(layout), '4,3'),
        [{ type: 'delete', objectId: id(2), objectType }],
      );
      expect(layout.size).toBe(0);
    },
  );

  it('creates a station with its name and default orientation, then a named robot', () => {
    let layout: WarehouseLayout = new Map();
    const element: SceneObject = { ...charger, facing: undefined };
    layout = check(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element, originKey: null },
        { column: 5, row: 5 },
      ),
      [
        {
          type: 'create',
          objectId: id(1),
          objectType: 'station',
          name: 'Зарядка A',
          x: 5,
          y: 5,
          direction: 'south',
        },
      ],
    );
    check(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        {
          element: { ...robot(2), kind: 'robot', column: 0, row: 0 },
          originKey: null,
        },
        { column: 5, row: 6 },
      ),
      [
        {
          type: 'create',
          objectId: id(2),
          objectType: 'robot',
          name: 'R-2',
          x: 5,
          y: 6,
        },
      ],
    );
  });

  it('moves a station with all its robots as a single group', () => {
    const layout = stationMap({ south: robot(2), north: robot(3) });
    const element = getSceneObjects(layout).get('5,5') as SceneObject;
    check(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element, originKey: '5,5' },
        { column: 5, row: 6 },
      ),
      [
        {
          type: 'moveGroup',
          moves: [
            { objectId: id(1), objectType: 'station', x: 5, y: 6 },
            { objectId: id(3), objectType: 'robot', x: 5, y: 5 },
            { objectId: id(2), objectType: 'robot', x: 5, y: 7 },
          ],
        },
      ],
    );
  });

  it('rotates four occupied sides using a group plus absolute station direction', () => {
    const layout = stationMap({
      north: robot(2),
      east: robot(3),
      south: robot(4),
      west: robot(5),
    });
    check(
      layout,
      planObjectRotation(layout, getSceneObjects(layout), grid, '5,5'),
      [
        {
          type: 'moveGroup',
          moves: [
            { objectId: id(5), objectType: 'robot', x: 5, y: 4 },
            { objectId: id(2), objectType: 'robot', x: 6, y: 5 },
            { objectId: id(3), objectType: 'robot', x: 5, y: 6 },
            { objectId: id(4), objectType: 'robot', x: 4, y: 5 },
          ],
        },
        {
          type: 'rotate',
          objectId: id(1),
          objectType: 'station',
          direction: 'east',
        },
      ],
    );
  });

  it('rotates a lone robot by moving it around the station', () => {
    const layout = stationMap({ south: robot(2) });
    check(
      layout,
      planObjectRotation(layout, getSceneObjects(layout), grid, '5,6'),
      [{ type: 'move', objectId: id(2), objectType: 'robot', x: 4, y: 5 }],
    );
  });

  it('moves a robot between stations without creating or deleting either station', () => {
    const layout = new Map(stationMap({ south: robot(2) }));
    layout.set('9,5', { ...charger, id: id(3), column: 9 });
    const element = getSceneObjects(layout).get('5,6') as SceneObject;
    check(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element, originKey: '5,6' },
        { column: 9, row: 6 },
      ),
      [{ type: 'move', objectId: id(2), objectType: 'robot', x: 9, y: 6 }],
    );
  });

  it('deletes a robot before allowing its station to be removed', () => {
    let layout = stationMap({ south: robot(2) });
    check(
      layout,
      planObjectRemoval(layout, getSceneObjects(layout), '5,5'),
      [],
    );
    layout = check(
      layout,
      planObjectRemoval(layout, getSceneObjects(layout), '5,6'),
      [{ type: 'delete', objectId: id(2), objectType: 'robot' }],
    );
    check(layout, planObjectRemoval(layout, getSceneObjects(layout), '5,5'), [
      { type: 'delete', objectId: id(1), objectType: 'station' },
    ]);
  });

  it('emits no commands for rejected placements or unchanged state', () => {
    const layout = stationMap();
    const element = getSceneObjects(layout).get('5,5') as SceneObject;
    check(layout, null, []);
    check(layout, { updates: [['5,5', charger]] }, []);
    check(
      layout,
      planPlacement(
        layout,
        getSceneObjects(layout),
        grid,
        { element, originKey: '5,5' },
        { column: 30, row: 30 },
      ),
      [],
    );
  });

  it('does not persist robot state or a change of assigned station at the same coordinates', () => {
    const layout = new Map(stationMap({ south: robot(2) }));
    const second: ChargingStation = { ...charger, id: id(3), row: 7 };
    layout.set('5,7', second);
    check(
      layout,
      {
        updates: [
          ['5,5', charger],
          [
            '5,7',
            {
              ...second,
              robots: { north: { ...robot(2), state: 'charging' } },
            },
          ],
        ],
      },
      [],
    );
  });

  it('sends zero orientation explicitly when wrapping around', () => {
    const fixture: Fixture = {
      id: id(2),
      kind: 'rack',
      column: 2,
      row: 2,
      quarterTurns: 3,
    };
    const layout: WarehouseLayout = new Map([['2,2', fixture]]);
    check(
      layout,
      planObjectRotation(layout, getSceneObjects(layout), grid, '2,2'),
      [
        {
          type: 'rotate',
          objectType: 'obstacle',
          objectId: id(2),
          quarterTurns: 0,
        },
      ],
    );
  });
});
