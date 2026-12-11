import type { RobotPhase } from '../../../generated/prisma/enums.js';
import { measureDistances } from './find-path.js';
import { isSameCell, type Cell, type Grid } from './grid.js';
import {
  compareIds,
  getNextPhase,
  type DeliveryTask,
  type EngineRobot,
} from './robot-state.js';
import { runTick, type RobotOutcome } from './simulation-engine.js';
import type { World } from './traffic-manager.js';

const MIN_SLOW_DELIVERY_TICKS = 200;
const SLOW_DELIVERY_TICKS_PER_CELL = 10;

export interface DeliveryWorld extends World {
  queuedTasks: readonly DeliveryTask[];
}

export interface Assignment {
  robot: EngineRobot;
  task: DeliveryTask;
}

export interface PhaseChange {
  robot: EngineRobot;
  task: DeliveryTask;
  position: Cell;
  phase: RobotPhase;
  target: Cell | null;
}

export interface TickResult {
  assignments: Assignment[];
  outcomes: RobotOutcome[];
  phaseChanges: PhaseChange[];
  slowRobots: EngineRobot[];
}

export const getSlowDeliveryTicks = ({ span }: Grid): number =>
  Math.max(MIN_SLOW_DELIVERY_TICKS, span * SLOW_DELIVERY_TICKS_PER_CELL);

export const isFree = ({ mode, phase, task }: EngineRobot): boolean =>
  phase === 'IDLE' && mode !== 'FAULTY' && task === null;

export const isBlocked = ({ mode, refuge }: EngineRobot): boolean =>
  mode === 'WAITING' || refuge !== null;

function findNearestRobot(
  grid: Grid,
  robots: readonly EngineRobot[],
  distances: ReadonlyMap<number, number>,
): EngineRobot | undefined {
  const getDistance = ({ position }: EngineRobot): number =>
    distances.get(grid.indexOf(position)) ?? Infinity;

  return robots
    .filter((robot) => getDistance(robot) < Infinity)
    .sort((a, b) => getDistance(a) - getDistance(b) || compareIds(a, b))[0];
}

export function assignTasks({
  grid,
  robots,
  queuedTasks,
}: DeliveryWorld): Assignment[] {
  const faultyCells = robots
    .filter(({ mode }) => mode === 'FAULTY')
    .map(({ position }) => position);
  const distancesByPickup = new Map<
    number,
    ReturnType<typeof measureDistances>
  >();
  const measureFrom = (pickup: Cell) => {
    const key = grid.indexOf(pickup);
    const distances =
      distancesByPickup.get(key) ?? measureDistances(grid, pickup, faultyCells);
    distancesByPickup.set(key, distances);

    return distances;
  };
  const assignments: Assignment[] = [];
  let freeRobots = robots.filter(isFree);

  for (const task of queuedTasks) {
    if (freeRobots.length === 0) {
      break;
    }

    if (grid.isFree(task.pickup) && grid.isFree(task.dropoff)) {
      const distances = measureFrom(task.pickup);
      const robot = distances.has(grid.indexOf(task.dropoff))
        ? findNearestRobot(grid, freeRobots, distances)
        : undefined;

      if (robot) {
        assignments.push({ robot, task });
        freeRobots = freeRobots.filter(({ id }) => id !== robot.id);
      }
    }
  }

  return assignments;
}

function startTask(
  robot: EngineRobot,
  task: DeliveryTask,
  tick: number,
): EngineRobot {
  return {
    ...robot,
    mode: 'ACTIVE',
    waitReason: null,
    waitingSinceTick: null,
    phase: 'TO_PICKUP',
    target: task.pickup,
    nextStep: null,
    refuge: null,
    task,
    assignedTick: tick,
  };
}

const TARGETS: Readonly<
  Record<RobotPhase, (task: DeliveryTask) => Cell | null>
> = {
  IDLE: () => null,
  TO_PICKUP: ({ pickup }) => pickup,
  LOADING: ({ pickup }) => pickup,
  TO_DROPOFF: ({ dropoff }) => dropoff,
  UNLOADING: ({ dropoff }) => dropoff,
};

function findPhaseChanges(
  robots: readonly EngineRobot[],
  outcomes: readonly RobotOutcome[],
): PhaseChange[] {
  const positions = new Map(
    outcomes.map(({ robot, position }) => [robot.id, position]),
  );

  return robots.flatMap((robot) => {
    const { task } = robot;
    const position = positions.get(robot.id) ?? robot.position;
    const phase = getNextPhase(robot, position);

    return task && phase !== robot.phase
      ? [{ robot, task, position, phase, target: TARGETS[phase](task) }]
      : [];
  });
}

export function runDeliveryTick(world: DeliveryWorld): TickResult {
  const { tick, grid } = world;
  const assignments = assignTasks(world);
  const tasks = new Map(assignments.map(({ robot, task }) => [robot.id, task]));
  const robots = world.robots.map((robot) => {
    const task = tasks.get(robot.id);

    return task ? startTask(robot, task, tick) : robot;
  });
  const outcomes = runTick({ ...world, robots });

  return {
    assignments,
    outcomes,
    phaseChanges: findPhaseChanges(robots, outcomes),
    slowRobots: robots.filter(
      ({ assignedTick }) =>
        assignedTick !== null &&
        tick - assignedTick === getSlowDeliveryTicks(grid),
    ),
  };
}

export const hasReachedRefuge = ({ robot, position }: RobotOutcome): boolean =>
  robot.refuge !== null && isSameCell(robot.refuge, position);
