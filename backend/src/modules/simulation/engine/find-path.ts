import { isSameCell, type Cell, type Grid } from './grid.js';

interface Visit {
  cell: Cell;
  cameFrom: Visit | null;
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
): Generator<Visit[]> {
  if (!grid.isFree(from)) {
    return;
  }
  const closed = grid.createMask(avoided);
  let layer: Visit[] = [{ cell: from, cameFrom: null }];
  closed[grid.indexOf(from)] = 1;

  while (layer.length > 0) {
    yield layer;
    const nextLayer: Visit[] = [];

    for (const visit of layer) {
      for (const { x, y } of DIRECTIONS) {
        const cell = { x: visit.cell.x + x, y: visit.cell.y + y };

        if (grid.isFree(cell) && closed[grid.indexOf(cell)] === 0) {
          closed[grid.indexOf(cell)] = 1;
          nextLayer.push({ cell, cameFrom: visit });
        }
      }
    }
    layer = nextLayer;
  }
}

function findClosest(
  grid: Grid,
  from: Cell,
  isGoal: (cell: Cell) => boolean,
  avoided: readonly Cell[],
): Visit[] {
  for (const layer of explore(grid, from, avoided)) {
    const goals = layer.filter(({ cell }) => isGoal(cell));

    if (goals.length > 0) {
      return goals;
    }
  }

  return [];
}

export function findNearest(
  grid: Grid,
  from: Cell,
  isGoal: (cell: Cell) => boolean,
  avoided: readonly Cell[] = [],
): Cell[] | null {
  const [visit] = findClosest(grid, from, isGoal, avoided);

  return visit ? toPath(visit) : null;
}

export function findClosestCells(
  grid: Grid,
  from: Cell,
  isGoal: (cell: Cell) => boolean,
  avoided: readonly Cell[] = [],
): Cell[] {
  return findClosest(grid, from, isGoal, avoided).map(({ cell }) => cell);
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
  let distance = 0;

  for (const layer of explore(grid, from, avoided)) {
    for (const { cell } of layer) {
      distances.set(grid.indexOf(cell), distance);
    }
    distance += 1;
  }

  return distances;
}
