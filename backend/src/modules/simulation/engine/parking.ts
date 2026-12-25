import { DIRECTIONS, findClosestCells } from './find-path.js';
import { isSameCell, type Cell } from './grid.js';
import {
  compareIds,
  isResting,
  isReturning,
  isTravelling,
  type EngineRobot,
} from './robot-state.js';
import { hasHeldTooLong, type World } from './traffic-manager.js';

export const PARKING_DELAY_MS = 30_000;

export interface ParkingWorld extends World {
  stations?: readonly Cell[];
  parkingDelayTicks?: number;
}

export const getParkingDelayTicks = (tickDurationMs: number): number =>
  Math.ceil(PARKING_DELAY_MS / tickDurationMs);

const isDue = (
  { mode, phase, refuge, updatedTick }: EngineRobot,
  tick: number,
  delayTicks: number,
): boolean =>
  phase === 'IDLE' &&
  mode === 'ACTIVE' &&
  refuge === null &&
  (tick - updatedTick) % delayTicks === 0;

const isOnTrip = (robot: EngineRobot): boolean =>
  isReturning(robot) && robot.mode !== 'FAULTY';

export const needsParking = (
  robot: EngineRobot,
  tick: number,
  delayTicks: number,
): boolean => isOnTrip(robot) || isDue(robot, tick, delayTicks);

function findParkingCell(
  world: ParkingWorld,
  { position }: EngineRobot,
  others: readonly EngineRobot[],
): Cell | null {
  const { tick, grid, stations = [], reservedCells = [] } = world;
  const { parkingDelayTicks = Infinity } = world;
  const standingRobots = others.filter(
    (other) =>
      other.mode === 'FAULTY' ||
      (isResting(other) && !isDue(other, tick, parkingDelayTicks)),
  );
  const unsuitable = [
    ...reservedCells,
    ...others.map((other) => other.position),
    ...others.filter(isReturning).flatMap(({ target }) => target ?? []),
  ];
  const suitable = stations
    .flatMap((station) =>
      DIRECTIONS.map(({ x, y }) => ({ x: station.x + x, y: station.y + y })),
    )
    .filter(
      (cell) =>
        grid.isFree(cell) &&
        !unsuitable.some((taken) => isSameCell(taken, cell)),
    );

  if (suitable.length === 0) {
    return null;
  }
  const suitableMask = grid.createMask(suitable);
  const closest = findClosestCells(
    grid,
    position,
    (cell) => suitableMask[grid.indexOf(cell)] === 1,
    standingRobots.map((standing) => standing.position),
  );

  return (
    suitable.find((cell) => closest.some((other) => isSameCell(cell, other))) ??
    null
  );
}

function isTargetTaken(
  { reservedCells = [] }: ParkingWorld,
  { target }: EngineRobot,
  others: readonly EngineRobot[],
): boolean {
  const unsuitable = [
    ...reservedCells,
    ...others
      .filter((other) => !isTravelling(other))
      .map(({ position }) => position),
  ];

  return (
    target === null || unsuitable.some((taken) => isSameCell(taken, target))
  );
}

const rest = (robot: EngineRobot): EngineRobot => ({
  ...robot,
  mode: 'ACTIVE',
  waitReason: null,
  waitingSinceTick: null,
  phase: 'IDLE',
  target: null,
  nextStep: null,
  refuge: null,
});

function planTrip(
  world: ParkingWorld,
  robot: EngineRobot,
  others: readonly EngineRobot[],
): EngineRobot {
  if (isOnTrip(robot)) {
    if (hasHeldTooLong(robot, world.tick)) {
      return rest(robot);
    }

    if (!isTargetTaken(world, robot, others)) {
      return robot;
    }
  }
  const target = findParkingCell(world, robot, others);

  if (!target) {
    return rest(robot);
  }

  if (isSameCell(target, robot.position)) {
    return { ...rest(robot), phase: 'PARKED' };
  }

  return {
    ...robot,
    phase: 'RETURNING_TO_CHARGER',
    target,
    nextStep: null,
    refuge: null,
  };
}

export function planParking(
  world: ParkingWorld,
): ReadonlyMap<string, EngineRobot> {
  const { tick, robots, parkingDelayTicks = Infinity } = world;
  const planned = new Map(robots.map((robot) => [robot.id, robot]));
  const candidates = robots.filter((robot) =>
    needsParking(robot, tick, parkingDelayTicks),
  );

  for (const robot of candidates.sort(compareIds)) {
    const others = [...planned.values()].filter(({ id }) => id !== robot.id);
    planned.set(robot.id, planTrip(world, robot, others));
  }

  return planned;
}
