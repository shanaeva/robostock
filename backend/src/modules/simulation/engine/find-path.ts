import { isSameCell, type Cell, type Grid } from './grid.js';

interface Visit {
  cell: Cell;
  cameFrom: Visit | null;
  distance: number;
}

export const DIRECTIONS: readonly Cell[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function toPath(lastVisit: Visit): Cell[] {
  const path: Cell[] = [];

  for (let visit = lastVisit; visit.cameFrom; visit = visit.cameFrom) {
    path.push(visit.cell);
  }

  return path.reverse();
}

function* explore(
  grid: Grid,
  from: Cell,
  avoided: readonly Cell[],
): Generator<Visit> {
  if (!grid.isFree(from)) {
    return;
  }
  const closed = grid.createMask(avoided);
  const queue: Visit[] = [{ cell: from, cameFrom: null, distance: 0 }];
  closed[grid.indexOf(from)] = 1;

  for (const visit of queue) {
    yield visit;

    for (const { x, y } of DIRECTIONS) {
      const cell = { x: visit.cell.x + x, y: visit.cell.y + y };

      if (grid.isFree(cell) && closed[grid.indexOf(cell)] === 0) {
        closed[grid.indexOf(cell)] = 1;
        queue.push({ cell, cameFrom: visit, distance: visit.distance + 1 });
      }
    }
  }
}

export function findNearest(
  grid: Grid,
  from: Cell,
  isGoal: (cell: Cell) => boolean,
  avoided: readonly Cell[] = [],
): Cell[] | null {
  for (const visit of explore(grid, from, avoided)) {
    if (isGoal(visit.cell)) {
      return toPath(visit);
    }
  }

  return null;
}

export function findPath(
  grid: Grid,
  from: Cell,
  to: Cell,
  avoided: readonly Cell[] = [],
): Cell[] | null {
  if (!grid.isFree(to) || avoided.some((cell) => isSameCell(cell, to))) {
    return null;
  }

  return findNearest(grid, from, (cell) => isSameCell(cell, to), avoided);
}

export function measureDistances(
  grid: Grid,
  from: Cell,
  avoided: readonly Cell[] = [],
): ReadonlyMap<number, number> {
  const distances = new Map<number, number>();

  for (const { cell, distance } of explore(grid, from, avoided)) {
    distances.set(grid.indexOf(cell), distance);
  }

  return distances;
}
