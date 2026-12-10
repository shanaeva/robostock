import { cellKey } from '../warehouse-map/warehouse-map.validator.js';

interface Cell {
  x: number;
  y: number;
}

interface UnfinishedTask {
  id: string;
  pickupX: number;
  pickupY: number;
  dropoffX: number;
  dropoffY: number;
}

export interface StartingRobot extends Cell {
  id: string;
  name: string;
  carriedTaskId: string | null;
  assignedTask: UnfinishedTask | null;
}

export interface StartingWarehouse {
  width: number;
  height: number;
  robots: readonly StartingRobot[];
  obstacles: readonly Cell[];
  stations: readonly Cell[];
  platforms: readonly Cell[];
}

const toKeys = (cells: readonly Cell[]): Set<string> =>
  new Set(cells.map(({ x, y }) => cellKey(x, y)));

function remainingTargets({
  carriedTaskId,
  assignedTask,
}: StartingRobot): Cell[] {
  if (!assignedTask) {
    return [];
  }
  const pickup = { x: assignedTask.pickupX, y: assignedTask.pickupY };
  const dropoff = { x: assignedTask.dropoffX, y: assignedTask.dropoffY };

  return carriedTaskId === null ? [pickup, dropoff] : [dropoff];
}

export function createInitialState(robot: StartingRobot) {
  const { id: robotId, x, y, carriedTaskId } = robot;
  const [target] = remainingTargets(robot);

  if (!target) {
    return { robotId, x, y, phase: 'IDLE' } as const;
  }

  return {
    robotId,
    x,
    y,
    phase: carriedTaskId === null ? 'TO_PICKUP' : 'TO_DROPOFF',
    targetX: target.x,
    targetY: target.y,
  } as const;
}

export function findStartProblem(warehouse: StartingWarehouse): string | null {
  const { width, height, robots, obstacles, stations, platforms } = warehouse;

  if (robots.length === 0) {
    return 'На складе нет роботов.';
  }
  const blockedCells = toKeys(obstacles);
  const occupiedCells = toKeys([...obstacles, ...stations, ...platforms]);
  const isOutside = ({ x, y }: Cell): boolean =>
    x < 0 || x >= width || y < 0 || y >= height;

  for (const robot of robots) {
    const { name, x, y } = robot;

    if (isOutside(robot) || occupiedCells.has(cellKey(x, y))) {
      return `Робот «${name}» стоит в недопустимой клетке (${String(x)}, ${String(y)}).`;
    }

    for (const target of remainingTargets(robot)) {
      if (isOutside(target) || blockedCells.has(cellKey(target.x, target.y))) {
        return `Робот «${name}» не может продолжить задание: клетка (${String(target.x)}, ${String(target.y)}) недоступна.`;
      }
    }
  }

  return null;
}
