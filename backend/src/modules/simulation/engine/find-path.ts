import { isSameCell, type Cell, type Grid } from './grid.js';

interface Visit {
  cell: Cell;
  cameFrom: Visit | null;
}

const DIRECTIONS: readonly Cell[] = [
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

export function findPath(
  grid: Grid,
  from: Cell,
  to: Cell,
  avoided: readonly Cell[] = [],
): Cell[] | null {
  const closed = grid.createMask(avoided);
  const isOpen = (cell: Cell): boolean =>
    grid.isFree(cell) && closed[grid.indexOf(cell)] === 0;

  if (!grid.isFree(from) || !isOpen(to)) {
    return null;
  }
  const queue: Visit[] = [{ cell: from, cameFrom: null }];
  closed[grid.indexOf(from)] = 1;

  for (const visit of queue) {
    if (isSameCell(visit.cell, to)) {
      return toPath(visit);
    }

    for (const { x, y } of DIRECTIONS) {
      const cell = { x: visit.cell.x + x, y: visit.cell.y + y };

      if (isOpen(cell)) {
        closed[grid.indexOf(cell)] = 1;
        queue.push({ cell, cameFrom: visit });
      }
    }
  }

  return null;
}
