import type { ObjectChange, ObjectOperation } from './warehouse-map.schemas.js';

export type MapObjectType = ObjectOperation['objectType'];

export interface MapObjectSnapshot {
  id: string;
  objectType: MapObjectType;
  x: number;
  y: number;
  hasUnfinishedTask?: boolean;
  hasTasks?: boolean;
}

export interface WarehouseMapState {
  width: number;
  height: number;
  reservedCells?: readonly { x: number; y: number }[];
  objects: readonly MapObjectSnapshot[];
}

export type OperationFailureReason =
  | 'ID_ALREADY_EXISTS'
  | 'NOT_FOUND'
  | 'OUT_OF_BOUNDS'
  | 'CELL_OCCUPIED'
  | 'STATION_HAS_ADJACENT_ROBOT'
  | 'CELL_RESERVED_BY_TASK'
  | 'ROBOT_HAS_UNFINISHED_TASK'
  | 'PLATFORM_HAS_UNFINISHED_TASK'
  | 'PLATFORM_HAS_TASKS';

export interface OperationFailure {
  index: number;
  reason: OperationFailureReason;
  change: ObjectChange;
}

export interface RobotAdjacencyFailure {
  reason: 'ROBOT_NOT_ADJACENT_TO_STATION';
  x: number;
  y: number;
  robotId?: string;
  index?: number;
}

export type ValidationFailure = OperationFailure | RobotAdjacencyFailure;

export type ValidationFailureReason = ValidationFailure['reason'];

export type BatchValidationResult =
  | { valid: true; operations: ObjectChange[] }
  | { valid: false; failure: ValidationFailure };

interface TrackedObject {
  id?: string;
  createdAt?: number;
  objectType: MapObjectType;
  x: number;
  y: number;
}

export const cellKey = (x: number, y: number): string =>
  `${String(x)},${String(y)}`;

const hasAdjacentCell = (
  cells: ReadonlySet<string>,
  x: number,
  y: number,
): boolean =>
  cells.has(cellKey(x - 1, y)) ||
  cells.has(cellKey(x + 1, y)) ||
  cells.has(cellKey(x, y - 1)) ||
  cells.has(cellKey(x, y + 1));

function findStationCells(
  objects: Iterable<Pick<MapObjectSnapshot, 'objectType' | 'x' | 'y'>>,
): Set<string> {
  const cells = new Set<string>();

  for (const { objectType, x, y } of objects) {
    if (objectType === 'station') {
      cells.add(cellKey(x, y));
    }
  }

  return cells;
}

export function validateObjectChanges(
  map: WarehouseMapState,
  changes: readonly ObjectChange[],
): BatchValidationResult {
  const objects = new Map<string, TrackedObject>();
  const occupied = new Set<string>();
  const robotCells = new Set<string>();
  const busyObjects = new Set<string>();
  const historicalPlatforms = new Set<string>();
  const reserved = new Set(map.reservedCells?.map(({ x, y }) => cellKey(x, y)));
  const dockedRobots = new Map<string, string>();
  const initialStations = findStationCells(map.objects);

  for (const object of map.objects) {
    const { id, objectType, x, y, hasUnfinishedTask, hasTasks } = object;
    const key = cellKey(x, y);
    objects.set(id, { id, objectType, x, y });
    occupied.add(key);

    if (objectType === 'robot') {
      robotCells.add(key);

      if (hasAdjacentCell(initialStations, x, y)) {
        dockedRobots.set(id, key);
      }
    }

    if (hasUnfinishedTask) {
      busyObjects.add(id);
    }

    if (hasTasks) {
      historicalPlatforms.add(id);
    }
  }

  const isInside = (x: number, y: number): boolean =>
    x >= 0 && x < map.width && y >= 0 && y < map.height;

  const isBusyPlatform = (
    { objectType }: TrackedObject,
    objectId: string,
  ): boolean => objectType !== 'robot' && busyObjects.has(objectId);

  const operations: ObjectChange[] = [];

  for (const [index, change] of changes.entries()) {
    const fail = (reason: OperationFailureReason): BatchValidationResult => ({
      valid: false,
      failure: { index, reason, change },
    });

    if (change.type === 'moveGroup') {
      const movedIds = new Set<string>();
      const movedCells = new Set<string>();
      // Release only group members' old cells. Other objects stay occupied.
      for (const move of change.moves) {
        const target = objects.get(move.objectId);

        if (!target || target.objectType !== move.objectType) {
          return fail('NOT_FOUND');
        }

        if (movedIds.has(move.objectId)) {
          return fail('ID_ALREADY_EXISTS');
        }

        if (!isInside(move.x, move.y)) {
          return fail('OUT_OF_BOUNDS');
        }
        const isMoved = move.x !== target.x || move.y !== target.y;

        if (isMoved && isBusyPlatform(target, move.objectId)) {
          return fail('PLATFORM_HAS_UNFINISHED_TASK');
        }

        if (isMoved) {
          movedCells.add(cellKey(move.x, move.y));
        }
        movedIds.add(move.objectId);
        occupied.delete(cellKey(target.x, target.y));

        if (target.objectType === 'robot') {
          robotCells.delete(cellKey(target.x, target.y));
        }
      }
      for (const move of change.moves) {
        const key = cellKey(move.x, move.y);

        if (occupied.has(key)) {
          return fail('CELL_OCCUPIED');
        }

        if (movedCells.has(key) && reserved.has(key)) {
          return fail('CELL_RESERVED_BY_TASK');
        }
        occupied.add(key);

        if (move.objectType === 'robot') {
          robotCells.add(key);
        }
        const target = objects.get(move.objectId);

        if (target) {
          target.x = move.x;
          target.y = move.y;
        }
      }
      operations.push(change);
      continue;
    }

    if (change.type === 'create') {
      if (objects.has(change.objectId)) {
        return fail('ID_ALREADY_EXISTS');
      }

      if (!isInside(change.x, change.y)) {
        return fail('OUT_OF_BOUNDS');
      }
      const key = cellKey(change.x, change.y);

      if (occupied.has(key)) {
        return fail('CELL_OCCUPIED');
      }

      if (reserved.has(key)) {
        return fail('CELL_RESERVED_BY_TASK');
      }
      occupied.add(key);

      if (change.objectType === 'robot') {
        robotCells.add(key);
      }
      objects.set(change.objectId, {
        createdAt: index,
        objectType: change.objectType,
        x: change.x,
        y: change.y,
      });
      operations.push(change);
      continue;
    }

    const target = objects.get(change.objectId);

    if (!target || target.objectType !== change.objectType) {
      return fail('NOT_FOUND');
    }

    if (change.type === 'rotate') {
      operations.push(change);
      continue;
    }

    if (change.type === 'delete') {
      // Checked against the batch state so far: another adjacent station does
      // not lift the restriction, but deleting the robot first does.
      if (
        target.objectType === 'station' &&
        hasAdjacentCell(robotCells, target.x, target.y)
      ) {
        return fail('STATION_HAS_ADJACENT_ROBOT');
      }

      if (target.objectType === 'robot' && busyObjects.has(change.objectId)) {
        return fail('ROBOT_HAS_UNFINISHED_TASK');
      }

      if (historicalPlatforms.has(change.objectId)) {
        return fail('PLATFORM_HAS_TASKS');
      }
      const key = cellKey(target.x, target.y);
      objects.delete(change.objectId);
      occupied.delete(key);

      if (target.objectType === 'robot') {
        robotCells.delete(key);
      }
      operations.push(change);
      continue;
    }

    if (!isInside(change.x, change.y)) {
      return fail('OUT_OF_BOUNDS');
    }

    if (change.x === target.x && change.y === target.y) {
      continue;
    }

    if (isBusyPlatform(target, change.objectId)) {
      return fail('PLATFORM_HAS_UNFINISHED_TASK');
    }
    const key = cellKey(change.x, change.y);

    if (occupied.has(key)) {
      return fail('CELL_OCCUPIED');
    }

    if (reserved.has(key)) {
      return fail('CELL_RESERVED_BY_TASK');
    }

    if (target.objectType === 'robot') {
      robotCells.delete(cellKey(target.x, target.y));
      robotCells.add(key);
    }
    occupied.delete(cellKey(target.x, target.y));
    occupied.add(key);
    target.x = change.x;
    target.y = change.y;
    operations.push(change);
  }

  const stations = findStationCells(objects.values());

  for (const { id, createdAt, objectType, x, y } of objects.values()) {
    const needsStation =
      id === undefined || dockedRobots.get(id) === cellKey(x, y);

    if (
      objectType === 'robot' &&
      needsStation &&
      !hasAdjacentCell(stations, x, y)
    ) {
      return {
        valid: false,
        failure: {
          reason: 'ROBOT_NOT_ADJACENT_TO_STATION',
          x,
          y,
          ...(id !== undefined && { robotId: id }),
          ...(createdAt !== undefined && { index: createdAt }),
        },
      };
    }
  }

  return { valid: true, operations };
}
