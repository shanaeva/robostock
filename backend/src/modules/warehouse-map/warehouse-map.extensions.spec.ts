import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  batchObjectChangesSchema,
  objectChangeSchema,
  type ObjectChange,
} from './warehouse-map.schemas.js';
import {
  validateObjectChanges,
  type WarehouseMapState,
} from './warehouse-map.validator.js';

const stationId = randomUUID();
const robotId = randomUUID();
const platformId = randomUUID();
const map: WarehouseMapState = {
  width: 10,
  height: 10,
  objects: [
    { id: stationId, objectType: 'station', x: 5, y: 5 },
    { id: robotId, objectType: 'robot', x: 5, y: 6 },
    { id: platformId, objectType: 'receiving', x: 1, y: 1 },
  ],
};

describe('extended map contract', () => {
  it.each(['receiving', 'shipping'] as const)(
    'accepts the full lifecycle of a %s platform',
    (objectType) => {
      for (const input of [
        {
          type: 'create',
          objectType,
          objectId: platformId,
          x: 1,
          y: 2,
          quarterTurns: 3,
        },
        { type: 'move', objectType, objectId: platformId, x: 2, y: 2 },
        { type: 'rotate', objectType, objectId: platformId, quarterTurns: 1 },
        { type: 'delete', objectType, objectId: platformId },
      ]) {
        expect(objectChangeSchema.parse(input)).toEqual(input);
      }
    },
  );

  it.each([-1, 4, 1.5, '1', null])(
    'rejects invalid quarterTurns %s',
    (quarterTurns) => {
      for (const type of ['create', 'rotate']) {
        const input = {
          type,
          objectId: platformId,
          objectType: 'shipping',
          quarterTurns,
          ...(type === 'create' ? { x: 1, y: 2 } : {}),
        };
        expect(objectChangeSchema.safeParse(input).success).toBe(false);
      }
    },
  );

  it('uses direction for station rotation and rejects robot rotation', () => {
    const rotation = {
      type: 'rotate',
      objectId: stationId,
      objectType: 'station',
      direction: 'east',
    };
    expect(objectChangeSchema.parse(rotation)).toEqual(rotation);
    expect(
      objectChangeSchema.safeParse({ ...rotation, direction: 'up' }).success,
    ).toBe(false);
    expect(
      objectChangeSchema.safeParse({ ...rotation, objectType: 'robot' })
        .success,
    ).toBe(false);
  });

  it('rejects empty and duplicate-member groups and counts members against the batch limit', () => {
    const move = { objectType: 'robot', objectId: robotId, x: 5, y: 4 };
    expect(
      objectChangeSchema.safeParse({ type: 'moveGroup', moves: [] }).success,
    ).toBe(false);
    expect(
      objectChangeSchema.safeParse({ type: 'moveGroup', moves: [move, move] })
        .success,
    ).toBe(false);
    const moves = Array.from({ length: 400 }, () => ({
      ...move,
      objectId: randomUUID(),
    }));
    const group = { type: 'moveGroup', moves };
    expect(
      batchObjectChangesSchema.safeParse({ changes: [group] }).success,
    ).toBe(true);
    expect(
      batchObjectChangesSchema.safeParse({
        changes: [group, { type: 'move', ...move }],
      }).success,
    ).toBe(false);
  });
});

describe('extended map validation', () => {
  it('moves a robot and uses its new position when checking station deletion', () => {
    const secondStation = randomUUID();
    const changes: ObjectChange[] = [
      {
        type: 'create',
        objectType: 'station',
        objectId: secondStation,
        name: 'S',
        direction: 'north',
        x: 8,
        y: 8,
      },
      { type: 'move', objectType: 'robot', objectId: robotId, x: 8, y: 9 },
      { type: 'delete', objectType: 'station', objectId: stationId },
    ];
    expect(validateObjectChanges(map, changes)).toEqual({
      valid: true,
      operations: changes,
    });
  });

  it('rejects a robot moved away from all stations', () => {
    expect(
      validateObjectChanges(map, [
        { type: 'move', objectType: 'robot', objectId: robotId, x: 9, y: 9 },
      ]),
    ).toMatchObject({
      valid: false,
      failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION' },
    });
  });

  it('moves a station into its robot’s old cell as one group', () => {
    const changes: ObjectChange[] = [
      {
        type: 'moveGroup',
        moves: [
          { objectType: 'station', objectId: stationId, x: 5, y: 6 },
          { objectType: 'robot', objectId: robotId, x: 5, y: 7 },
        ],
      },
    ];
    const original = structuredClone(map);
    expect(validateObjectChanges(map, changes)).toEqual({
      valid: true,
      operations: changes,
    });
    expect(map).toEqual(original);
  });

  it('rotates four robots around an occupied station without intermediate collisions', () => {
    const cells = [
      [5, 4],
      [6, 5],
      [5, 6],
      [4, 5],
    ] as const;
    const robots = cells.map(([x, y]) => ({
      id: randomUUID(),
      objectType: 'robot' as const,
      x,
      y,
    }));
    const crowdedMap: WarehouseMapState = {
      ...map,
      objects: [map.objects[0], ...robots].filter((o) => o !== undefined),
    };
    const changes: ObjectChange[] = [
      {
        type: 'rotate',
        objectType: 'station',
        objectId: stationId,
        direction: 'east',
      },
      {
        type: 'moveGroup',
        moves: robots.map((robot, index) => {
          const [x, y] = cells[(index + 1) % 4] ?? cells[0];

          return { objectType: 'robot', objectId: robot.id, x, y };
        }),
      },
    ];
    expect(validateObjectChanges(crowdedMap, changes)).toEqual({
      valid: true,
      operations: changes,
    });
  });

  it.each([
    [
      'CELL_OCCUPIED',
      { objectType: 'station', objectId: stationId, x: 1, y: 1 },
    ],
    [
      'OUT_OF_BOUNDS',
      { objectType: 'station', objectId: stationId, x: 10, y: 5 },
    ],
    ['NOT_FOUND', { objectType: 'shipping', objectId: platformId, x: 2, y: 1 }],
    ['NOT_FOUND', { objectType: 'robot', objectId: randomUUID(), x: 2, y: 1 }],
  ] as const)('rejects invalid group members: %s', (reason, move) => {
    expect(
      validateObjectChanges(map, [{ type: 'moveGroup', moves: [move] }]),
    ).toMatchObject({ valid: false, failure: { reason } });
  });

  it('rejects two group members targeting the same cell', () => {
    expect(
      validateObjectChanges(map, [
        {
          type: 'moveGroup',
          moves: [
            { objectType: 'station', objectId: stationId, x: 3, y: 3 },
            { objectType: 'robot', objectId: robotId, x: 3, y: 3 },
          ],
        },
      ]),
    ).toMatchObject({ valid: false, failure: { reason: 'CELL_OCCUPIED' } });
  });

  it('does not treat platforms as charging stations and includes them in occupancy', () => {
    expect(
      validateObjectChanges(map, [
        {
          type: 'create',
          objectType: 'robot',
          objectId: randomUUID(),
          name: 'R',
          x: 1,
          y: 2,
        },
      ]),
    ).toMatchObject({ failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION' } });
    expect(
      validateObjectChanges(map, [
        {
          type: 'create',
          objectType: 'shipping',
          objectId: randomUUID(),
          x: 5,
          y: 6,
        },
      ]),
    ).toMatchObject({ failure: { reason: 'CELL_OCCUPIED' } });
    expect(
      validateObjectChanges(map, [
        {
          type: 'rotate',
          objectType: 'shipping',
          objectId: platformId,
          quarterTurns: 1,
        },
      ]),
    ).toMatchObject({ failure: { reason: 'NOT_FOUND' } });
  });
});
