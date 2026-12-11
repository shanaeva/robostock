import type { RobotWaitReason } from '../../../generated/prisma/enums.js';
import type { Refusal, Step } from './collision-resolver.js';
import { findPath } from './find-path.js';
import { isSameCell, type Cell, type Grid } from './grid.js';
import { compareSeniority, findRefugePaths } from './right-of-way.js';
import {
  compareIds,
  isHolding,
  isReturning,
  isSteppingAside,
  isTravelling,
  type EngineRobot,
  type Traveller,
} from './robot-state.js';

export const REROUTE_INTERVAL_TICKS = 3;
export const HOLD_LIMIT_TICKS = 12;

export interface World {
  tick: number;
  grid: Grid;
  robots: readonly EngineRobot[];
  reservedCells?: readonly Cell[];
}

export interface TrafficPlan {
  steps: Step[];
  refused: Refusal[];
  newPaths: ReadonlyMap<string, readonly Cell[]>;
}

const getWaitStart = ({ waitingSinceTick }: EngineRobot): number =>
  waitingSinceTick ?? Number.MAX_SAFE_INTEGER;

const comparePriority = (a: EngineRobot, b: EngineRobot): number =>
  Number(isReturning(a)) - Number(isReturning(b)) ||
  getWaitStart(a) - getWaitStart(b) ||
  compareIds(a, b);

const isPlanningDue = (robot: EngineRobot, tick: number): boolean =>
  robot.mode !== 'WAITING' ||
  (tick - robot.waitingSinceTick) % REROUTE_INTERVAL_TICKS === 0;

export const hasHeldTooLong = (robot: EngineRobot, tick: number): boolean =>
  robot.mode === 'WAITING' && tick - robot.waitingSinceTick >= HOLD_LIMIT_TICKS;

const isStuck = (robot: EngineRobot, tick: number): boolean =>
  !isReturning(robot) &&
  (isHolding(robot) ||
    (robot.mode === 'WAITING' &&
      robot.nextStep !== null &&
      robot.refuge === null &&
      isPlanningDue(robot, tick)));

function findAnyPath(
  { grid, robots }: World,
  { position, target }: Traveller,
): Cell[] | null {
  const faultyRobots = robots.filter((other) => other.mode === 'FAULTY');

  return findPath(
    grid,
    position,
    target,
    faultyRobots.map((other) => other.position),
  );
}

function findClearPath(
  { grid, robots }: World,
  { id, position, target }: Traveller,
): Cell[] | null {
  const otherRobots = robots.filter((other) => other.id !== id);

  return findPath(
    grid,
    position,
    target,
    otherRobots.map((other) => other.position),
  );
}

const isTargetOfSenior = ({ tick, robots }: World, robot: Traveller): boolean =>
  robots.some(
    (other) =>
      isTravelling(other) &&
      isHolding(other) &&
      !hasHeldTooLong(other, tick) &&
      isSameCell(other.target, robot.target) &&
      compareSeniority(other, robot) < 0,
  );

function findPathFromRefuge(world: World, robot: Traveller): Cell[] | null {
  if (isTargetOfSenior(world, robot)) {
    return null;
  }
  const clearPath = findClearPath(world, robot);

  return clearPath === null && hasHeldTooLong(robot, world.tick)
    ? findAnyPath(world, robot)
    : clearPath;
}

function findNewPath(
  world: World,
  robot: Traveller,
  newPaths: ReadonlyMap<string, readonly Cell[]>,
): Cell[] | null {
  const { tick, robots } = world;
  const { mode, nextStep } = robot;

  if (isHolding(robot)) {
    return findPathFromRefuge(world, robot);
  }

  if (!isPlanningDue(robot, tick)) {
    return null;
  }

  if (!nextStep) {
    return findAnyPath(world, robot);
  }
  const isBlockerRerouted = robots.some(
    (other) => newPaths.has(other.id) && isSameCell(other.position, nextStep),
  );

  return mode === 'WAITING' && !isBlockerRerouted
    ? findClearPath(world, robot)
    : null;
}

const mustYield = (world: World, robot: Traveller, to: Cell): boolean =>
  isSameCell(to, robot.target) && isTargetOfSenior(world, robot);

function explainMissingPath(
  { tick, grid }: World,
  robot: Traveller,
): RobotWaitReason {
  if (isHolding(robot)) {
    return 'LOWER_PRIORITY';
  }

  if (robot.mode === 'WAITING' && !isPlanningDue(robot, tick)) {
    return robot.waitReason;
  }

  return findPath(grid, robot.position, robot.target)
    ? 'FAULTY_ROBOT_BLOCKING'
    : 'NO_PATH';
}

export function planTraffic(world: World): TrafficPlan {
  const { tick, robots } = world;
  const travellers = robots.filter(isTravelling).sort(comparePriority);
  const ownPaths = new Map<string, readonly Cell[]>();
  const steps: Step[] = [];
  const refused: Refusal[] = [];

  for (const robot of travellers.toReversed()) {
    const path = findNewPath(world, robot, ownPaths);

    if (path) {
      ownPaths.set(robot.id, path);
    }
  }
  const stuckRobots = travellers.filter(
    (robot) => isStuck(robot, tick) && !ownPaths.has(robot.id),
  );
  const refugePaths = findRefugePaths(world, stuckRobots, ownPaths);
  const movers = robots
    .filter(
      (robot) =>
        isTravelling(robot) ||
        isSteppingAside(robot) ||
        refugePaths.has(robot.id),
    )
    .sort(comparePriority);

  for (const robot of movers) {
    const refugePath = refugePaths.get(robot.id);
    const ownPath = ownPaths.get(robot.id);
    const keptRefuge = ownPath ? null : robot.refuge;
    const refuge = refugePath?.at(-1) ?? keptRefuge;
    const to = (refugePath ?? ownPath)?.[0] ?? robot.nextStep;
    const mover = { ...robot, refuge };
    const isYielding =
      isTravelling(robot) && to !== null && mustYield(world, robot, to);

    if (to && !isYielding) {
      steps.push({ robot: mover, to });
    } else {
      const reason =
        isTravelling(robot) && !isYielding
          ? explainMissingPath(world, robot)
          : 'LOWER_PRIORITY';
      refused.push({ robot: mover, reason });
    }
  }

  return { steps, refused, newPaths: new Map([...ownPaths, ...refugePaths]) };
}
