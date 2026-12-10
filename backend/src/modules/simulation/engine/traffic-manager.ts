import type { RobotWaitReason } from '../../../generated/prisma/enums.js';
import type { Refusal, Step } from './collision-resolver.js';
import { findPath } from './find-path.js';
import { isSameCell, type Cell, type Grid } from './grid.js';
import {
  compareIds,
  isTravelling,
  type EngineRobot,
  type Traveller,
} from './robot-state.js';

export const REROUTE_INTERVAL_TICKS = 3;

export interface World {
  tick: number;
  grid: Grid;
  robots: readonly EngineRobot[];
}

export interface TrafficPlan {
  steps: Step[];
  refused: Refusal[];
  newPaths: ReadonlyMap<string, readonly Cell[]>;
}

const getWaitStart = ({ waitingSinceTick }: EngineRobot): number =>
  waitingSinceTick ?? Number.MAX_SAFE_INTEGER;

const comparePriority = (a: EngineRobot, b: EngineRobot): number =>
  getWaitStart(a) - getWaitStart(b) || compareIds(a, b);

const isPlanningDue = (robot: EngineRobot, tick: number): boolean =>
  robot.mode !== 'WAITING' ||
  (tick - robot.waitingSinceTick) % REROUTE_INTERVAL_TICKS === 0;

function findNewPath(
  { tick, grid, robots }: World,
  robot: Traveller,
  newPaths: ReadonlyMap<string, readonly Cell[]>,
): Cell[] | null {
  const { mode, position, target, nextStep } = robot;

  if (!isPlanningDue(robot, tick)) {
    return null;
  }

  if (!nextStep) {
    const faultyRobots = robots.filter((other) => other.mode === 'FAULTY');

    return findPath(
      grid,
      position,
      target,
      faultyRobots.map((other) => other.position),
    );
  }

  if (mode !== 'WAITING') {
    return null;
  }
  const otherRobots = robots.filter((other) => other.id !== robot.id);
  const isBlockerRerouted = otherRobots.some(
    (other) => newPaths.has(other.id) && isSameCell(other.position, nextStep),
  );

  if (isBlockerRerouted) {
    return null;
  }

  return findPath(
    grid,
    position,
    target,
    otherRobots.map((other) => other.position),
  );
}

function explainMissingPath(
  { tick, grid }: World,
  robot: Traveller,
): RobotWaitReason {
  if (robot.mode === 'WAITING' && !isPlanningDue(robot, tick)) {
    return robot.waitReason;
  }

  return findPath(grid, robot.position, robot.target)
    ? 'FAULTY_ROBOT_BLOCKING'
    : 'NO_PATH';
}

export function planTraffic(world: World): TrafficPlan {
  const travellers = world.robots.filter(isTravelling).sort(comparePriority);
  const newPaths = new Map<string, readonly Cell[]>();
  const steps: Step[] = [];
  const refused: Refusal[] = [];

  for (const robot of travellers.toReversed()) {
    const path = findNewPath(world, robot, newPaths);

    if (path) {
      newPaths.set(robot.id, path);
    }
  }

  for (const robot of travellers) {
    const to = newPaths.get(robot.id)?.[0] ?? robot.nextStep;

    if (to) {
      steps.push({ robot, to });
    } else {
      refused.push({ robot, reason: explainMissingPath(world, robot) });
    }
  }

  return { steps, refused, newPaths };
}
