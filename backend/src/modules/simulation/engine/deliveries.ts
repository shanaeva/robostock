import type { RobotPhase } from '../../../generated/prisma/enums.js';
import { measureDistances } from './find-path.js';
import { isSameCell, type Cell, type Grid } from './grid.js';
import { planParking, type ParkingWorld } from './parking.js';
import {
  compareIds,
  getNextPhase,
  isAvailable,
  isReturning,
  type DeliveryTask,
  type EngineRobot,
} from './robot-state.js';
import { runTick, type RobotOutcome } from './simulation-engine.js';

const MIN_SLOW_DELIVERY_TICKS = 200;
const SLOW_DELIVERY_TICKS_PER_CELL = 10;

export interface DeliveryWorld extends ParkingWorld {
  queuedTasks: readonly DeliveryTask[];
}

export interface Assignment {
  robot: EngineRobot;
  task: DeliveryTask;
}

export interface PhaseChange {
  robot: EngineRobot;
  task: DeliveryTask | null;
  position: Cell;
  phase: RobotPhase;
  target: Cell | null;
}

export interface TickResult {
  assignments: Assignment[];
  outcomes: RobotOutcome[];
  phaseChanges: PhaseChange[];
  slowRobots: EngineRobot[];
  plannedRobots: EngineRobot[];
  abandonedTrips: EngineRobot[];
}

export const getSlowDeliveryTicks = ({ span }: Grid): number =>
  Math.max(MIN_SLOW_DELIVERY_TICKS, span * SLOW_DELIVERY_TICKS_PER_CELL);

export const isFree = (robot: EngineRobot): boolean =>
  isAvailable(robot) && robot.mode !== 'FAULTY' && robot.task === null;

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
  Record<RobotPhase, (task: DeliveryTask | null) => Cell | null>
> = {
  IDLE: () => null,
  TO_PICKUP: (task) => task?.pickup ?? null,
  LOADING: (task) => task?.pickup ?? null,
  TO_DROPOFF: (task) => task?.dropoff ?? null,
  UNLOADING: (task) => task?.dropoff ?? null,
  RETURNING_TO_CHARGER: () => null,
  PARKED: () => null,
};

function findPhaseChanges(
  robots: readonly EngineRobot[],
  plannedRobots: ReadonlyMap<string, EngineRobot>,
  outcomes: readonly RobotOutcome[],
): PhaseChange[] {
  const positions = new Map(
    outcomes.map(({ robot, position }) => [robot.id, position]),
  );

  return robots.flatMap((robot) => {
    const { task } = robot;
    const planned = plannedRobots.get(robot.id) ?? robot;
    const position = positions.get(robot.id) ?? robot.position;
    const phase = getNextPhase(planned, position);
    const target =
      phase === planned.phase ? planned.target : TARGETS[phase](task);
    const isChanged = phase !== robot.phase || planned.target !== robot.target;

    return isChanged && (task !== null || isAvailable(robot))
      ? [{ robot, task, position, phase, target }]
      : [];
  });
}

export function runDeliveryTick(world: DeliveryWorld): TickResult {
  const { tick, grid, reservedCells = [] } = world;
  const assignments = assignTasks(world);
  const tasks = new Map(assignments.map(({ robot, task }) => [robot.id, task]));
  const robots = world.robots.map((robot) => {
    const task = tasks.get(robot.id);

    return task ? startTask(robot, task, tick) : robot;
  });
  const planned = planParking({ ...world, robots });
  const plannedRobots = [...planned.values()];
  const outcomes = runTick({
    ...world,
    robots: plannedRobots,
    reservedCells: [
      ...reservedCells,
      ...plannedRobots
        .filter(isReturning)
        .flatMap(({ target }) => target ?? []),
    ],
  });

  return {
    assignments,
    outcomes,
    phaseChanges: findPhaseChanges(robots, planned, outcomes),
    plannedRobots,
    abandonedTrips: robots.filter(
      (robot) => isReturning(robot) && planned.get(robot.id) !== robot,
    ),
    slowRobots: robots.filter(
      ({ assignedTick }) =>
        assignedTick !== null &&
        tick - assignedTick === getSlowDeliveryTicks(grid),
    ),
  };
}

export const hasReachedRefuge = ({ robot, position }: RobotOutcome): boolean =>
  robot.refuge !== null && isSameCell(robot.refuge, position);
