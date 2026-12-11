import { DIRECTIONS, findNearest, findPath } from './find-path.js';
import { isSameCell, type Cell } from './grid.js';
import {
  canMove,
  compareIds,
  isHolding,
  isResting,
  isTravelling,
  type EngineRobot,
  type Traveller,
} from './robot-state.js';
import type { World } from './traffic-manager.js';

type Paths = ReadonlyMap<string, readonly Cell[]>;

const getAssignedTick = ({ assignedTick }: EngineRobot): number =>
  assignedTick ?? Number.MAX_SAFE_INTEGER;

export const compareSeniority = (a: EngineRobot, b: EngineRobot): number =>
  getAssignedTick(a) - getAssignedTick(b) || compareIds(a, b);

const canStepAside = (robot: EngineRobot): boolean =>
  isResting(robot)
    ? robot.mode !== 'FAULTY' &&
      (robot.refuge === null || robot.mode === 'WAITING')
    : robot.mode === 'WAITING' && canMove(robot);

class RightOfWay {
  readonly refugePaths = new Map<string, Cell[]>();
  private readonly occupants: ReadonlyMap<number, EngineRobot>;

  constructor(
    private readonly world: World,
    private readonly ownPaths: Paths,
  ) {
    this.occupants = new Map(
      world.robots.map((robot) => [world.grid.indexOf(robot.position), robot]),
    );
  }

  clearFor(robot: Traveller): void {
    const way = this.findWay(robot);

    if (!way || this.isPlanned(robot)) {
      return;
    }
    const blockers = way.flatMap((cell) => this.findOccupant(cell) ?? []);
    const [nearest] = blockers;

    if (
      !nearest ||
      !canStepAside(nearest) ||
      blockers.some((blocker) => this.isPlanned(blocker))
    ) {
      return;
    }
    const forbidden = [robot.position, ...way];
    const tried = new Set([robot.id]);
    const candidates = blockers.sort(compareSeniority).reverse();
    const isCleared = (others: readonly EngineRobot[]): boolean =>
      others.some((other) => this.sendAside(other, forbidden, tried));

    const juniors = candidates.filter(
      (other) => compareSeniority(other, robot) > 0,
    );

    if (
      !isCleared(juniors) &&
      !isHolding(robot) &&
      !this.stepBack(robot, nearest, forbidden)
    ) {
      isCleared(candidates);
    }
  }

  private stepBack(
    robot: Traveller,
    blocker: EngineRobot,
    forbidden: readonly Cell[],
  ): boolean {
    const others = this.world.robots.filter(({ id }) => id !== robot.id);
    const way = isTravelling(blocker)
      ? this.findWay(blocker)
      : (this.findRefugePath(blocker, forbidden, others) ??
        this.findRefugePath(blocker, forbidden, []));

    return (
      way !== null &&
      way.some((cell) => isSameCell(cell, robot.position)) &&
      this.sendAside(robot, [blocker.position, ...way], new Set([blocker.id]))
    );
  }

  private sendAside(
    robot: EngineRobot,
    forbidden: readonly Cell[],
    tried: Set<string>,
  ): boolean {
    if (tried.has(robot.id) || this.isPlanned(robot) || !canStepAside(robot)) {
      return false;
    }
    tried.add(robot.id);
    const path = this.findRefugePath(robot, forbidden);

    if (path) {
      this.refugePaths.set(robot.id, path);

      return true;
    }
    const { x, y } = robot.position;

    return DIRECTIONS.some((direction) => {
      const neighbour = this.findOccupant({
        x: x + direction.x,
        y: y + direction.y,
      });

      return (
        neighbour !== undefined &&
        this.sendAside(neighbour, [...forbidden, robot.position], tried)
      );
    });
  }

  private findRefugePath(
    robot: EngineRobot,
    forbidden: readonly Cell[],
    obstacles: readonly EngineRobot[] = this.world.robots,
  ): Cell[] | null {
    const { grid, reservedCells = [] } = this.world;
    const taken = [...this.refugePaths.values()].flat();
    const unsuitable = grid.createMask([
      robot.position,
      ...forbidden,
      ...reservedCells.filter((cell) => grid.isFree(cell)),
      ...taken,
    ]);
    const otherRobots = obstacles.filter(({ id }) => id !== robot.id);

    return findNearest(
      grid,
      robot.position,
      (cell) => unsuitable[grid.indexOf(cell)] === 0,
      otherRobots.map(({ position }) => position),
    );
  }

  private findWay({ position, target }: Traveller): Cell[] | null {
    const { grid, robots } = this.world;
    const faultyRobots = robots.filter(({ mode }) => mode === 'FAULTY');

    return findPath(
      grid,
      position,
      target,
      faultyRobots.map((faulty) => faulty.position),
    );
  }

  private findOccupant(cell: Cell): EngineRobot | undefined {
    const { grid } = this.world;

    return grid.isFree(cell)
      ? this.occupants.get(grid.indexOf(cell))
      : undefined;
  }

  private isPlanned({ id }: EngineRobot): boolean {
    return this.ownPaths.has(id) || this.refugePaths.has(id);
  }
}

export function findRefugePaths(
  world: World,
  stuckRobots: readonly Traveller[],
  ownPaths: Paths,
): Paths {
  const rightOfWay = new RightOfWay(world, ownPaths);

  for (const robot of stuckRobots.toSorted(compareSeniority)) {
    rightOfWay.clearFor(robot);
  }

  return rightOfWay.refugePaths;
}
