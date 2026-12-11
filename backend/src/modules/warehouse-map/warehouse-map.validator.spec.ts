import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ObjectChange, ObjectOperation } from './warehouse-map.schemas.js';
import {
  validateObjectChanges,
  type MapObjectSnapshot,
  type WarehouseMapState,
} from './warehouse-map.validator.js';

const OBSTACLE_ID = '11111111-1111-4111-8111-111111111111';
const STATION_ID = '22222222-2222-4222-8222-222222222222';
const ROBOT_ID = '33333333-3333-4333-8333-333333333333';
const SECOND_STATION_ID = '44444444-4444-4444-8444-444444444444';
const MISSING_ID = '99999999-9999-4999-8999-999999999999';

const snapshotObjects: MapObjectSnapshot[] = [
  { id: OBSTACLE_ID, objectType: 'obstacle', x: 1, y: 1 },
  { id: STATION_ID, objectType: 'station', x: 2, y: 2 },
  { id: ROBOT_ID, objectType: 'robot', x: 2, y: 3 },
  { id: SECOND_STATION_ID, objectType: 'station', x: 2, y: 4 },
];

const makeMap = (
  objects: MapObjectSnapshot[] = snapshotObjects,
): WarehouseMapState => ({ width: 20, height: 20, objects });

const createObstacle = (x: number, y: number): ObjectOperation => ({
  type: 'create',
  objectId: randomUUID(),
  objectType: 'obstacle',
  x,
  y,
});
const createStation = (x: number, y: number): ObjectOperation => ({
  type: 'create',
  objectId: randomUUID(),
  objectType: 'station',
  name: 'Station',
  x,
  y,
  direction: 'north',
});
const createRobot = (x: number, y: number): ObjectOperation => ({
  type: 'create',
  objectId: randomUUID(),
  objectType: 'robot',
  name: 'Robot',
  x,
  y,
});
const remove = (
  objectType: 'obstacle' | 'station' | 'robot',
  objectId: string,
): ObjectOperation => ({ type: 'delete', objectType, objectId });
const move = (
  objectType: 'obstacle' | 'station' | 'robot',
  objectId: string,
  x: number,
  y: number,
): ObjectOperation => ({ type: 'move', objectType, objectId, x, y });

const validate = (changes: ObjectChange[], map = makeMap()) =>
  validateObjectChanges(map, changes);

const adjacencyFailure = (
  x: number,
  y: number,
  extra: { robotId?: string; index?: number } = {},
) => ({
  valid: false,
  failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION', x, y, ...extra },
});

describe('validateObjectChanges', () => {
  describe('create', () => {
    it('accepts creating an object in an empty cell', () => {
      const change = createObstacle(5, 5);
      expect(validate([change])).toEqual({ valid: true, operations: [change] });
    });

    it('rejects creating an object outside the map', () => {
      const change = createRobot(20, 5);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'OUT_OF_BOUNDS', change },
      });
      expect(validate([createObstacle(-1, 0)])).toMatchObject({
        failure: { reason: 'OUT_OF_BOUNDS' },
      });
      expect(validate([createObstacle(0, 20)])).toMatchObject({
        failure: { reason: 'OUT_OF_BOUNDS' },
      });
    });

    it('rejects overlap with an object of the same type', () => {
      const change = createObstacle(1, 1);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'CELL_OCCUPIED', change },
      });
    });

    it.each([
      ['obstacle', createStation(1, 1)],
      ['station', createRobot(2, 2)],
      ['robot', createObstacle(2, 3)],
    ])(
      'rejects overlap with an existing %s of a different type',
      (_t, change) => {
        expect(validate([change])).toMatchObject({
          valid: false,
          failure: { index: 0, reason: 'CELL_OCCUPIED' },
        });
      },
    );

    it('rejects two creations at the same coordinates in one batch', () => {
      const second = createRobot(7, 7);
      expect(validate([createObstacle(7, 7), second])).toEqual({
        valid: false,
        failure: { index: 1, reason: 'CELL_OCCUPIED', change: second },
      });
    });
  });

  describe('delete', () => {
    it.each([
      ['obstacle', OBSTACLE_ID],
      ['robot', ROBOT_ID],
    ] as const)('accepts deleting an existing %s', (objectType, id) => {
      const change = remove(objectType, id);
      expect(validate([change])).toEqual({ valid: true, operations: [change] });
    });

    it('rejects deleting a nonexistent object with NOT_FOUND', () => {
      const change = remove('robot', MISSING_ID);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'NOT_FOUND', change },
      });
    });

    it('rejects deleting the same object twice', () => {
      const second = remove('obstacle', OBSTACLE_ID);
      expect(validate([remove('obstacle', OBSTACLE_ID), second])).toEqual({
        valid: false,
        failure: { index: 1, reason: 'NOT_FOUND', change: second },
      });
    });

    it('rejects a wrong objectType for an existing objectId', () => {
      const change = remove('robot', OBSTACLE_ID);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'NOT_FOUND', change },
      });
    });

    it('frees the cell for a later creation', () => {
      const changes = [remove('robot', ROBOT_ID), createObstacle(2, 3)];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });
  });

  describe('move', () => {
    it.each([
      ['obstacle', move('obstacle', OBSTACLE_ID, 10, 10)],
      ['station', move('station', STATION_ID, 0, 19)],
    ])('accepts moving a %s to an empty cell', (_t, change) => {
      expect(validate([change])).toEqual({ valid: true, operations: [change] });
    });

    it('rejects moving an object outside the map', () => {
      const change = move('obstacle', OBSTACLE_ID, 20, 0);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'OUT_OF_BOUNDS', change },
      });
      expect(validate([move('station', STATION_ID, 0, -1)])).toMatchObject({
        failure: { reason: 'OUT_OF_BOUNDS' },
      });
    });

    it.each([
      ['obstacle', move('station', STATION_ID, 1, 1)],
      ['station', move('obstacle', OBSTACLE_ID, 2, 2)],
      ['robot', move('obstacle', OBSTACLE_ID, 2, 3)],
    ])('rejects moving into a cell occupied by a %s', (_t, change) => {
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'CELL_OCCUPIED', change },
      });
    });

    it('treats moving to the current cell as a valid no-op', () => {
      const result = validate([move('obstacle', OBSTACLE_ID, 1, 1)]);
      expect(result).toEqual({ valid: true, operations: [] });
    });

    it('keeps a no-op move from releasing the cell', () => {
      expect(
        validate([move('obstacle', OBSTACLE_ID, 1, 1), createRobot(1, 1)]),
      ).toMatchObject({
        failure: { index: 1, reason: 'CELL_OCCUPIED' },
      });
    });

    it('frees the old cell for reuse later in the batch', () => {
      const changes = [
        move('obstacle', OBSTACLE_ID, 10, 10),
        createStation(1, 1),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('occupies the new cell after a move', () => {
      const blocked = createObstacle(10, 10);
      expect(
        validate([move('obstacle', OBSTACLE_ID, 10, 10), blocked]),
      ).toEqual({
        valid: false,
        failure: { index: 1, reason: 'CELL_OCCUPIED', change: blocked },
      });
    });

    it('tracks the moved position for later operations', () => {
      const changes = [
        move('station', STATION_ID, 8, 8),
        move('obstacle', OBSTACLE_ID, 2, 2),
        remove('station', STATION_ID),
        createObstacle(8, 8),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('rejects an unknown objectId with NOT_FOUND', () => {
      const change = move('station', MISSING_ID, 5, 5);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'NOT_FOUND', change },
      });
    });

    it('rejects an incorrect objectType for an existing objectId', () => {
      const change = move('station', OBSTACLE_ID, 5, 5);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'NOT_FOUND', change },
      });
    });

    it('reports NOT_FOUND before OUT_OF_BOUNDS', () => {
      expect(validate([move('station', MISSING_ID, 99, 99)])).toMatchObject({
        failure: { reason: 'NOT_FOUND' },
      });
    });
  });

  describe('robots and charging stations', () => {
    it.each(['obstacle', 'station'] as const)(
      'cannot move a robot by claiming it is a %s',
      (objectType) => {
        expect(validate([move(objectType, ROBOT_ID, 3, 2)])).toMatchObject({
          failure: { index: 0, reason: 'NOT_FOUND' },
        });
      },
    );

    it.each([
      ['west', 1, 5],
      ['east', 3, 5],
      ['north', 2, 4],
      ['south', 2, 6],
    ])('accepts a created robot with a station to the %s', (_d, x, y) => {
      const changes = [createStation(2, 5), createRobot(x, y)];
      expect(validate(changes, makeMap([]))).toEqual({
        valid: true,
        operations: changes,
      });
    });

    it('rejects a created robot that only touches a station diagonally', () => {
      const result = validate(
        [createStation(5, 5), createRobot(6, 6)],
        makeMap([]),
      );
      expect(result).toMatchObject({
        valid: false,
        failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION' },
      });
    });

    it('rejects a created robot next to an obstacle or another robot', () => {
      expect(
        validate([createObstacle(5, 5), createRobot(5, 6)], makeMap([])),
      ).toMatchObject({
        failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION' },
      });
      expect(validate([createRobot(3, 3)])).toMatchObject({
        failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION' },
      });
    });

    it('rejects a robot on a map without stations', () => {
      expect(validate([createRobot(5, 5)], makeMap([]))).toMatchObject({
        failure: { reason: 'ROBOT_NOT_ADJACENT_TO_STATION' },
      });
    });

    it.each([
      ['west', 4, 5],
      ['east', 6, 5],
      ['north', 5, 4],
      ['south', 5, 6],
    ])('rejects deleting a station with a robot to the %s', (_d, x, y) => {
      const change = remove('station', STATION_ID);
      const map = makeMap([
        { id: STATION_ID, objectType: 'station', x: 5, y: 5 },
        { id: ROBOT_ID, objectType: 'robot', x, y },
      ]);
      expect(validate([change], map)).toEqual({
        valid: false,
        failure: { index: 0, reason: 'STATION_HAS_ADJACENT_ROBOT', change },
      });
    });

    it('rejects deleting a station even when another one stays adjacent', () => {
      const change = remove('station', STATION_ID);
      expect(validate([change])).toEqual({
        valid: false,
        failure: { index: 0, reason: 'STATION_HAS_ADJACENT_ROBOT', change },
      });
    });

    it('accepts deleting a station whose only nearby robot is diagonal', () => {
      const change = remove('station', STATION_ID);
      const map = makeMap([
        { id: STATION_ID, objectType: 'station', x: 5, y: 5 },
        { id: ROBOT_ID, objectType: 'robot', x: 6, y: 6 },
        { id: SECOND_STATION_ID, objectType: 'station', x: 7, y: 6 },
      ]);
      expect(validate([change], map)).toEqual({
        valid: true,
        operations: [change],
      });
    });

    it('accepts deleting the robot and then its stations', () => {
      const changes = [
        remove('robot', ROBOT_ID),
        remove('station', STATION_ID),
        remove('station', SECOND_STATION_ID),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('rejects deleting the station before its robot', () => {
      expect(
        validate([remove('station', STATION_ID), remove('robot', ROBOT_ID)]),
      ).toMatchObject({
        failure: { index: 0, reason: 'STATION_HAS_ADJACENT_ROBOT' },
      });
    });

    it('considers robots created earlier in the batch', () => {
      const map = makeMap([
        { id: STATION_ID, objectType: 'station', x: 5, y: 5 },
      ]);
      expect(
        validate([createRobot(5, 6), remove('station', STATION_ID)], map),
      ).toMatchObject({
        failure: { index: 1, reason: 'STATION_HAS_ADJACENT_ROBOT' },
      });
    });

    it('evaluates a deletion at the position the station was moved to', () => {
      const away = [
        move('station', STATION_ID, 10, 10),
        remove('station', STATION_ID),
      ];
      expect(validate(away)).toEqual({ valid: true, operations: away });
      expect(
        validate([
          move('station', STATION_ID, 3, 3),
          remove('station', STATION_ID),
        ]),
      ).toMatchObject({
        failure: { index: 1, reason: 'STATION_HAS_ADJACENT_ROBOT' },
      });
    });

    it('accepts moving a station away when another one stays adjacent', () => {
      const change = move('station', STATION_ID, 10, 10);
      expect(validate([change])).toEqual({ valid: true, operations: [change] });
    });

    it('rejects moving the only adjacent stations away', () => {
      const changes = [
        move('station', STATION_ID, 10, 10),
        move('station', SECOND_STATION_ID, 12, 12),
      ];
      expect(validate(changes)).toEqual(
        adjacencyFailure(2, 3, { robotId: ROBOT_ID }),
      );
    });

    it('validates adjacency against the final state of the batch', () => {
      const changes = [
        move('station', STATION_ID, 10, 10),
        move('station', SECOND_STATION_ID, 12, 12),
        createStation(1, 3),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('accepts a robot created before its station in the same batch', () => {
      const changes = [createRobot(8, 8), createStation(8, 9)];
      expect(validate(changes, makeMap([]))).toEqual({
        valid: true,
        operations: changes,
      });
    });

    it('accepts replacing a robot next to a moved station', () => {
      const changes = [
        remove('robot', ROBOT_ID),
        createRobot(10, 10),
        move('station', STATION_ID, 10, 11),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('reports another robot that loses its only station', () => {
      const otherRobotId = '66666666-6666-4666-8666-666666666666';
      const otherStationId = '55555555-5555-4555-8555-555555555555';
      const objects: MapObjectSnapshot[] = [
        ...snapshotObjects,
        { id: otherRobotId, objectType: 'robot', x: 15, y: 15 },
        { id: otherStationId, objectType: 'station', x: 15, y: 16 },
      ];
      expect(
        validate([move('station', otherStationId, 18, 18)], makeMap(objects)),
      ).toEqual(adjacencyFailure(15, 15, { robotId: otherRobotId }));
    });

    it('prefers per-operation failures over the final adjacency check', () => {
      expect(
        validate([createRobot(10, 10), createObstacle(2, 2)]),
      ).toMatchObject({
        failure: { index: 1, reason: 'CELL_OCCUPIED' },
      });
    });

    it('lets a saved robot stay away from stations', () => {
      const map = makeMap([
        { id: OBSTACLE_ID, objectType: 'obstacle', x: 1, y: 1 },
        { id: ROBOT_ID, objectType: 'robot', x: 9, y: 9 },
      ]);
      const change = createObstacle(5, 5);

      expect(validate([move('obstacle', OBSTACLE_ID, 1, 1)], map)).toEqual({
        valid: true,
        operations: [],
      });
      expect(validate([change], map)).toEqual({
        valid: true,
        operations: [change],
      });
    });

    it.each<[string, ObjectChange]>([
      ['a move', move('robot', ROBOT_ID, 15, 15)],
      [
        'a group move',
        {
          type: 'moveGroup',
          moves: [{ objectType: 'robot', objectId: ROBOT_ID, x: 15, y: 15 }],
        },
      ],
    ])('lets a saved robot leave its stations with %s', (_t, change) => {
      expect(validate([change])).toEqual({ valid: true, operations: [change] });
    });

    it.each([
      ['an obstacle', 1, 1, 'CELL_OCCUPIED'],
      ['a station', 2, 2, 'CELL_OCCUPIED'],
      ['a negative cell', -1, 0, 'OUT_OF_BOUNDS'],
      ['a cell beyond the map', 0, 20, 'OUT_OF_BOUNDS'],
    ] as const)(
      'rejects moving a saved robot onto %s',
      (_target, x, y, reason) => {
        const change = move('robot', ROBOT_ID, x, y);
        expect(validate([change])).toEqual({
          valid: false,
          failure: { index: 0, reason, change },
        });
      },
    );

    it('rejects moving a saved robot onto another robot', () => {
      const other: MapObjectSnapshot = {
        id: MISSING_ID,
        objectType: 'robot',
        x: 9,
        y: 9,
      };
      const change = move('robot', ROBOT_ID, 9, 9);
      expect(validate([change], makeMap([...snapshotObjects, other]))).toEqual({
        valid: false,
        failure: { index: 0, reason: 'CELL_OCCUPIED', change },
      });
    });

    it('rejects a new robot moved away from stations in its first batch', () => {
      const created = createRobot(3, 2);
      expect(
        validate([created, move('robot', created.objectId, 15, 15)]),
      ).toEqual(adjacencyFailure(15, 15, { index: 0 }));
    });

    it('frees the stations of a saved robot that left them', () => {
      const changes = [
        move('robot', ROBOT_ID, 15, 15),
        remove('station', STATION_ID),
        remove('station', SECOND_STATION_ID),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('still protects the station of a robot that returned to its cell', () => {
      expect(
        validate([
          move('robot', ROBOT_ID, 15, 15),
          move('station', STATION_ID, 10, 10),
          move('station', SECOND_STATION_ID, 12, 12),
          move('robot', ROBOT_ID, 2, 3),
        ]),
      ).toEqual(adjacencyFailure(2, 3, { robotId: ROBOT_ID }));
    });

    it('rejects deleting a robot with an unfinished task', () => {
      const objects = snapshotObjects.map((object) => ({
        ...object,
        hasUnfinishedTask: object.id === ROBOT_ID,
      }));
      const change = remove('robot', ROBOT_ID);

      expect(
        validate([createObstacle(5, 5), change], makeMap(objects)),
      ).toEqual({
        valid: false,
        failure: { index: 1, reason: 'ROBOT_HAS_UNFINISHED_TASK', change },
      });
    });

    it('lets a robot with an unfinished task move', () => {
      const objects = snapshotObjects.map((object) => ({
        ...object,
        hasUnfinishedTask: object.id === ROBOT_ID,
      }));
      const change = move('robot', ROBOT_ID, 15, 15);

      expect(validate([change], makeMap(objects))).toEqual({
        valid: true,
        operations: [change],
      });
    });

    it('accepts a valid final map for a batch of only no-op moves', () => {
      expect(validate([move('station', STATION_ID, 2, 2)])).toEqual({
        valid: true,
        operations: [],
      });
    });

    it('reports the create index of a newly created robot', () => {
      expect(validate([createObstacle(5, 5), createRobot(10, 10)])).toEqual(
        adjacencyFailure(10, 10, { index: 1 }),
      );
    });

    it('reports no index for a robot stranded by a station move', () => {
      const result = validate([
        move('station', STATION_ID, 10, 10),
        move('station', SECOND_STATION_ID, 12, 12),
      ]);
      expect(result).toEqual(adjacencyFailure(2, 3, { robotId: ROBOT_ID }));
      expect(result).not.toHaveProperty('failure.index');
    });
  });

  describe('batches', () => {
    it('allows moving and deleting an object created in the same batch', () => {
      const created = createObstacle(5, 5);
      const changes = [
        created,
        move('obstacle', created.objectId, 6, 5),
        remove('obstacle', created.objectId),
        createStation(6, 5),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('rejects an ID already used by another object type', () => {
      const change = { ...createObstacle(5, 5), objectId: STATION_ID };
      expect(validate([change])).toMatchObject({
        valid: false,
        failure: { index: 0, reason: 'ID_ALREADY_EXISTS' },
      });
    });

    it('rejects duplicate IDs within a batch', () => {
      const first = createObstacle(5, 5);
      const second = { ...createStation(6, 5), objectId: first.objectId };
      expect(validate([first, second])).toMatchObject({
        valid: false,
        failure: { index: 1, reason: 'ID_ALREADY_EXISTS' },
      });
    });

    it('accepts a valid sequence of mixed operations in order', () => {
      const changes = [
        createObstacle(5, 5),
        move('obstacle', OBSTACLE_ID, 5, 6),
        remove('robot', ROBOT_ID),
        remove('station', STATION_ID),
        createRobot(3, 4),
        move('obstacle', OBSTACLE_ID, 5, 7),
        createStation(5, 6),
      ];
      expect(validate(changes)).toEqual({ valid: true, operations: changes });
    });

    it('fails the whole batch when only the last operation fails', () => {
      const last = move('station', STATION_ID, 1, 1);
      const result = validate([
        createObstacle(5, 5),
        createRobot(6, 6),
        remove('robot', ROBOT_ID),
        last,
      ]);
      expect(result).toEqual({
        valid: false,
        failure: { index: 3, reason: 'CELL_OCCUPIED', change: last },
      });
    });

    it('stops at the first failing operation', () => {
      const result = validate([
        createObstacle(5, 5),
        createObstacle(5, 5),
        createObstacle(30, 30),
      ]);
      expect(result).toMatchObject({
        failure: { index: 1, reason: 'CELL_OCCUPIED' },
      });
    });

    it('accepts the corner cells 0 and 19 on a 20x20 map', () => {
      const changes = [
        createObstacle(0, 0),
        createObstacle(19, 19),
        createRobot(0, 19),
        createStation(0, 18),
        createStation(19, 0),
      ];
      expect(validate(changes, makeMap([]))).toEqual({
        valid: true,
        operations: changes,
      });
    });

    it('uses the provided dimensions', () => {
      const small = { width: 3, height: 2, objects: [] };
      expect(
        validateObjectChanges(small, [createObstacle(2, 1)]),
      ).toMatchObject({ valid: true });
      expect(
        validateObjectChanges(small, [createObstacle(3, 1)]),
      ).toMatchObject({ valid: false });
      expect(
        validateObjectChanges(small, [createObstacle(2, 2)]),
      ).toMatchObject({ valid: false });
    });

    it('does not mutate the snapshot or the changes', () => {
      const objects = snapshotObjects.map((o) => ({ ...o }));
      const map = makeMap(objects);
      const changes = [
        move('obstacle', OBSTACLE_ID, 10, 10),
        remove('robot', ROBOT_ID),
        remove('station', STATION_ID),
        createRobot(3, 4),
      ];
      const objectsBefore = structuredClone(objects);
      const changesBefore = structuredClone(changes);

      validateObjectChanges(map, changes);
      validateObjectChanges(map, [createObstacle(1, 1)]);

      expect(map.objects).toBe(objects);
      expect(objects).toEqual(objectsBefore);
      expect(changes).toEqual(changesBefore);
    });

    it('gives the same result when called twice on the same snapshot', () => {
      const changes = [remove('robot', ROBOT_ID), createRobot(3, 4)];
      const map = makeMap();
      expect(validateObjectChanges(map, changes)).toEqual(
        validateObjectChanges(map, changes),
      );
    });
  });
});

describe('validateObjectChanges with transport tasks', () => {
  const RECEIVING_ID = '55555555-5555-4555-8555-555555555555';
  const SHIPPING_ID = '66666666-6666-4666-8666-666666666666';
  const reservedCell = { x: 7, y: 7 };

  const makeTaskMap = (
    receiving: Partial<MapObjectSnapshot> = {},
    reservedCells = [reservedCell],
  ): WarehouseMapState => ({
    ...makeMap([
      ...snapshotObjects,
      { id: RECEIVING_ID, objectType: 'receiving', x: 8, y: 7, ...receiving },
      { id: SHIPPING_ID, objectType: 'shipping', x: 12, y: 12 },
    ]),
    reservedCells,
  });
  const apply = (map: WarehouseMapState, ...changes: ObjectChange[]) => {
    const result = validateObjectChanges(map, changes);

    return result.valid ? null : result.failure;
  };
  const movePlatform = (x: number, y: number, objectId = RECEIVING_ID) =>
    ({
      type: 'move',
      objectType: objectId === RECEIVING_ID ? 'receiving' : 'shipping',
      objectId,
      x,
      y,
    }) as const;
  const removePlatform = (objectId = RECEIVING_ID) =>
    ({
      type: 'delete',
      objectType: objectId === RECEIVING_ID ? 'receiving' : 'shipping',
      objectId,
    }) as const;
  const moveGroup = (
    ...moves: Extract<ObjectChange, { type: 'moveGroup' }>['moves']
  ): ObjectChange => ({ type: 'moveGroup', moves });

  describe('on a reserved cell', () => {
    const { x, y } = reservedCell;
    const movable = [
      ['obstacle', OBSTACLE_ID],
      ['station', SECOND_STATION_ID],
      ['robot', ROBOT_ID],
      ['receiving', RECEIVING_ID],
      ['shipping', SHIPPING_ID],
    ] as const;

    it.each([
      ['obstacle', createObstacle(x, y)],
      ['station', createStation(x, y)],
      ['robot', createRobot(x, y)],
      ['receiving', { ...createObstacle(x, y), objectType: 'receiving' }],
      ['shipping', { ...createObstacle(x, y), objectType: 'shipping' }],
    ] as [string, ObjectChange][])('rejects creating a %s', (_type, change) => {
      expect(apply(makeTaskMap(), change)).toEqual({
        index: 0,
        reason: 'CELL_RESERVED_BY_TASK',
        change,
      });
    });

    it.each(movable)('rejects moving a %s', (objectType, objectId) => {
      expect(
        apply(makeTaskMap(), { type: 'move', objectType, objectId, x, y }),
      ).toMatchObject({ reason: 'CELL_RESERVED_BY_TASK' });
    });

    it.each(movable)('rejects group-moving a %s', (objectType, objectId) => {
      expect(
        apply(makeTaskMap(), moveGroup({ objectType, objectId, x, y })),
      ).toMatchObject({ reason: 'CELL_RESERVED_BY_TASK' });
    });

    it('reports the occupant first when the cell is also occupied', () => {
      const map = makeTaskMap({ x, y });

      expect(apply(map, createObstacle(x, y))).toMatchObject({
        reason: 'CELL_OCCUPIED',
      });
      expect(apply(map, move('obstacle', OBSTACLE_ID, x, y))).toMatchObject({
        reason: 'CELL_OCCUPIED',
      });
    });

    it('allows the neighbouring cells', () => {
      expect(apply(makeTaskMap(), createObstacle(x, y + 1))).toBeNull();
      expect(apply(makeTaskMap(), createObstacle(x + 1, y + 1))).toBeNull();
    });

    it.each([
      ['a move', move('robot', ROBOT_ID, 2, 3)],
      [
        'a group move',
        moveGroup({ objectType: 'robot', objectId: ROBOT_ID, x: 2, y: 3 }),
      ],
    ] as [string, ObjectChange][])(
      'allows %s that keeps a robot where it stands',
      (_name, change) => {
        expect(apply(makeTaskMap({}, [{ x: 2, y: 3 }]), change)).toBeNull();
      },
    );

    it('allows leaving it', () => {
      expect(
        apply(makeTaskMap({}, [{ x: 2, y: 3 }]), move('robot', ROBOT_ID, 3, 2)),
      ).toBeNull();
    });

    it('rejects coming back within the same batch', () => {
      expect(
        apply(
          makeTaskMap({}, [{ x: 2, y: 3 }]),
          move('robot', ROBOT_ID, 3, 2),
          move('robot', ROBOT_ID, 2, 3),
        ),
      ).toMatchObject({ index: 1, reason: 'CELL_RESERVED_BY_TASK' });
    });

    it('rejects handing it to another member of a group', () => {
      expect(
        apply(
          makeTaskMap({}, [{ x: 1, y: 1 }]),
          moveGroup(
            { objectType: 'obstacle', objectId: OBSTACLE_ID, x: 12, y: 12 },
            { objectType: 'shipping', objectId: SHIPPING_ID, x: 1, y: 1 },
          ),
        ),
      ).toMatchObject({ reason: 'CELL_RESERVED_BY_TASK' });
    });
  });

  describe('on a platform with an unfinished task', () => {
    const busy = { hasUnfinishedTask: true, hasTasks: true };

    it.each([
      ['moving it', movePlatform(15, 15), 'PLATFORM_HAS_UNFINISHED_TASK'],
      [
        'moving it sideways',
        movePlatform(9, 7),
        'PLATFORM_HAS_UNFINISHED_TASK',
      ],
      ['moving it down', movePlatform(8, 8), 'PLATFORM_HAS_UNFINISHED_TASK'],
      [
        'group-moving it',
        moveGroup({
          objectType: 'receiving',
          objectId: RECEIVING_ID,
          x: 15,
          y: 15,
        }),
        'PLATFORM_HAS_UNFINISHED_TASK',
      ],
      ['deleting it', removePlatform(), 'PLATFORM_HAS_TASKS'],
    ] as [string, ObjectChange, string][])(
      'rejects %s',
      (_name, change, reason) => {
        expect(apply(makeTaskMap(busy), change)).toEqual({
          index: 0,
          reason,
          change,
        });
      },
    );

    it.each([
      [
        'rotating it',
        {
          type: 'rotate',
          objectType: 'receiving',
          objectId: RECEIVING_ID,
          quarterTurns: 1,
        },
      ],
      ['a move that changes nothing', movePlatform(8, 7)],
      [
        'a group move that changes nothing',
        moveGroup({
          objectType: 'receiving',
          objectId: RECEIVING_ID,
          x: 8,
          y: 7,
        }),
      ],
      ['moving another platform', movePlatform(15, 15, SHIPPING_ID)],
      ['deleting another platform', removePlatform(SHIPPING_ID)],
    ] as [string, ObjectChange][])('allows %s', (_name, change) => {
      expect(apply(makeTaskMap(busy), change)).toBeNull();
    });
  });

  describe('on a platform with only finished tasks', () => {
    const used = { hasUnfinishedTask: false, hasTasks: true };

    it('allows moving it', () => {
      expect(apply(makeTaskMap(used), movePlatform(15, 15))).toBeNull();
    });

    it('rejects deleting it', () => {
      expect(apply(makeTaskMap(used), removePlatform())).toMatchObject({
        reason: 'PLATFORM_HAS_TASKS',
      });
    });
  });

  it('still lets a robot with an unfinished task be moved', () => {
    const map = makeMap(
      snapshotObjects.map((object) =>
        object.id === ROBOT_ID
          ? { ...object, hasUnfinishedTask: true }
          : object,
      ),
    );

    expect(apply(map, move('robot', ROBOT_ID, 10, 10))).toBeNull();
  });
});
