import type {
  MapObjectCreate,
  MapObjectMove,
  MapObjectRotation,
  MapObjectType,
  WarehouseMapChange,
} from '@/entities/warehouse';
import type { LayoutChange } from './layout';
import { fixtureElements, type WarehouseLayout } from './layoutModel';
import type { ElementKind, SceneObject } from './types';

const objectTypes: Record<ElementKind, MapObjectType> = {
  rack: 'obstacle',
  charger: 'station',
  robot: 'robot',
  receiving: 'receiving',
  shipping: 'shipping',
};

function createCommand(object: SceneObject): MapObjectCreate {
  const base = {
    type: 'create' as const,
    objectId: object.id,
    x: object.column,
    y: object.row,
  };

  if (object.kind === 'charger' || object.kind === 'robot') {
    if (!object.name) {
      throw new Error('A station or robot must have a name before creation');
    }

    return object.kind === 'charger'
      ? {
          ...base,
          objectType: 'station',
          name: object.name,
          direction: object.facing ?? 'south',
        }
      : { ...base, objectType: 'robot', name: object.name };
  }

  return {
    ...base,
    objectType: object.kind === 'rack' ? 'obstacle' : object.kind,
    quarterTurns: object.quarterTurns ?? 0,
  };
}

function rotationCommand(
  previous: SceneObject,
  next: SceneObject,
): MapObjectRotation | null {
  if (previous.kind === 'charger' && next.kind === 'charger') {
    const direction = next.facing ?? 'south';

    return direction === (previous.facing ?? 'south')
      ? null
      : {
          type: 'rotate',
          objectId: next.id,
          objectType: 'station',
          direction,
        };
  }

  if (
    previous.kind === 'robot' ||
    previous.kind === 'charger' ||
    next.kind === 'robot' ||
    next.kind === 'charger'
  ) {
    return null;
  }
  const quarterTurns = next.quarterTurns ?? 0;

  return quarterTurns === (previous.quarterTurns ?? 0)
    ? null
    : {
        type: 'rotate',
        objectId: next.id,
        objectType: next.kind === 'rack' ? 'obstacle' : next.kind,
        quarterTurns,
      };
}

/** Convert one accepted editor action, not a diff across several gestures.
 * Keep the returned array together when batching: robot adjacency is checked
 * by the server after the whole batch, including station rotations and moves.
 */
export function mapCommandsForChange(
  layout: WarehouseLayout,
  change: LayoutChange | null,
): WarehouseMapChange[] {
  if (!change) {
    return [];
  }

  // Inspect only changed fixtures (including their robots), not the whole map.
  // A move removes one cell and adds another; UUID joins both into one object.
  const before = new Map<string, SceneObject>();
  const after = new Map<string, SceneObject>();
  const updates = new Map(change.updates);
  for (const [key, next] of updates) {
    const previous = layout.get(key);

    if (previous) {
      for (const object of fixtureElements(previous)) {
        before.set(object.id, object);
      }
    }

    if (next) {
      for (const object of fixtureElements(next)) {
        after.set(object.id, object);
      }
    }
  }

  const deleted = [...before.values()].filter(
    (object) => !after.has(object.id),
  );
  // A robot must be removed before the station next to it.
  deleted.sort(
    (a, b) => Number(b.kind === 'robot') - Number(a.kind === 'robot'),
  );
  const commands: WarehouseMapChange[] = deleted.map((object) => ({
    type: 'delete',
    objectId: object.id,
    objectType: objectTypes[object.kind],
  }));
  const moves: MapObjectMove[] = [];
  const rotations: MapObjectRotation[] = [];
  const created: SceneObject[] = [];
  for (const object of after.values()) {
    const previous = before.get(object.id);

    if (!previous) {
      created.push(object);
      continue;
    }

    if (previous.kind !== object.kind) {
      throw new Error('An existing object cannot change its type');
    }

    if (previous.column !== object.column || previous.row !== object.row) {
      moves.push({
        objectId: object.id,
        objectType: objectTypes[object.kind],
        x: object.column,
        y: object.row,
      });
    }
    const rotation = rotationCommand(previous, object);

    if (rotation) {
      rotations.push(rotation);
    }
  }

  if (moves.length === 1) {
    commands.push({ type: 'move', ...moves[0] });
  }

  if (moves.length > 1) {
    commands.push({ type: 'moveGroup', moves });
  }
  created.sort(
    (a, b) => Number(a.kind === 'robot') - Number(b.kind === 'robot'),
  );
  commands.push(...created.map(createCommand), ...rotations);

  return commands;
}
