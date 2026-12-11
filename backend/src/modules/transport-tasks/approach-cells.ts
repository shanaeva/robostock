import {
  DIRECTIONS,
  measureDistances,
} from '../simulation/engine/find-path.js';
import type { Cell, Grid } from '../simulation/engine/grid.js';

export interface ApproachCells {
  pickup: Cell;
  dropoff: Cell;
}

const findFreeNeighbours = (grid: Grid, { x, y }: Cell): Cell[] =>
  DIRECTIONS.map((direction) => ({
    x: x + direction.x,
    y: y + direction.y,
  })).filter((cell) => grid.isFree(cell));

export function chooseApproachCells(
  grid: Grid,
  pickupPlatform: Cell,
  dropoffPlatform: Cell,
): ApproachCells | null {
  const dropoffs = findFreeNeighbours(grid, dropoffPlatform);
  let shortest = Infinity;
  let chosen: ApproachCells | null = null;

  for (const pickup of findFreeNeighbours(grid, pickupPlatform)) {
    const distances = measureDistances(grid, pickup);

    for (const dropoff of dropoffs) {
      const distance = distances.get(grid.indexOf(dropoff)) ?? Infinity;

      if (distance > 0 && distance < shortest) {
        shortest = distance;
        chosen = { pickup, dropoff };
      }
    }
  }

  return chosen;
}
