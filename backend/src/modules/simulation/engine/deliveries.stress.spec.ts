import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  createRandom,
  EngineSimulation,
  FAULTY,
  makeRobot,
} from '../../../../test/engine-fixture.js';
import { chooseApproachCells } from '../../transport-tasks/approach-cells.js';
import { measureDistances } from './find-path.js';
import { Grid, isSameCell, type Cell } from './grid.js';
import type { EngineRobot } from './robot-state.js';

interface Scenario {
  robots: number;
  blockedPercent: number;
  platforms: number;
  queue: number;
  tasksPerMille: number;
  breakdownsPerMille?: number;
}

const SIZE = 20;
const TICKS = 2000;
const key = ({ x, y }: Cell) => `${String(x)}:${String(y)}`;
const PHASES = ['IDLE', 'TO_PICKUP', 'LOADING', 'TO_DROPOFF', 'UNLOADING'];

function buildWarehouse(scenario: Scenario, seed: number) {
  const random = createRandom(seed);
  const cells = Array.from({ length: SIZE * SIZE }, (_, index) =>
    at(index % SIZE, Math.floor(index / SIZE)),
  );
  const obstacles = cells.filter(() => random(100) < scenario.blockedPercent);
  const taken = new Set(obstacles.map(key));
  const takePlatforms = () =>
    Array.from({ length: scenario.platforms }, () => {
      const free = cells.filter((cell) => !taken.has(key(cell)));
      const cell = free[random(free.length)] ?? at(0, 0);
      taken.add(key(cell));

      return cell;
    });
  const receiving = takePlatforms();
  const shipping = takePlatforms();
  const grid = new Grid(SIZE, SIZE, [...obstacles, ...receiving, ...shipping]);
  const trips = receiving.flatMap((from) =>
    shipping.flatMap((to) => chooseApproachCells(grid, from, to) ?? []),
  );
  const [first] = trips;

  if (!first) {
    return null;
  }
  const reachable = measureDistances(grid, first.pickup);
  const area = cells.filter((cell) => reachable.has(grid.indexOf(cell)));

  if (area.length < SIZE * 3) {
    return null;
  }
  const starts = new Map<string, Cell>();

  while (starts.size < scenario.robots) {
    const cell = area[random(area.length)] ?? first.pickup;
    starts.set(key(cell), cell);
  }

  return {
    grid,
    random,
    blocked: taken,
    trips: trips.filter(({ pickup }) => reachable.has(grid.indexOf(pickup))),
    robots: [...starts.values()].map((cell, index) =>
      makeRobot(`robot-${String(index)}`, cell),
    ),
  };
}

function findViolation(
  blocked: ReadonlySet<string>,
  before: ReadonlyMap<string, EngineRobot>,
  after: readonly EngineRobot[],
  mayLeave: ReadonlySet<string>,
): string | null {
  const taken = new Set<string>();

  for (const robot of after) {
    const { id, position, phase, task } = robot;
    const old = before.get(id);

    if (!old) {
      return `${id} appeared`;
    }
    const steps =
      Math.abs(position.x - old.position.x) +
      Math.abs(position.y - old.position.y);
    const isOutside =
      Math.min(position.x, position.y) < 0 ||
      Math.max(position.x, position.y) >= SIZE;

    if (steps > 1 || isOutside || blocked.has(key(position))) {
      return `${id} made an illegal step`;
    }

    if (taken.has(key(position))) {
      return `${id} shares a cell`;
    }
    taken.add(key(position));

    const isSwapped = after.some(
      (other) =>
        other.id !== id &&
        steps === 1 &&
        isSameCell(other.position, old.position) &&
        isSameCell(before.get(other.id)?.position ?? position, position),
    );

    if (isSwapped) {
      return `${id} swapped cells`;
    }
    const isWorking = ['LOADING', 'UNLOADING'].includes(old.phase);
    const isParked = old.phase === 'IDLE' && !mayLeave.has(id);

    if (steps === 1 && (isWorking || isParked || old.mode === 'FAULTY')) {
      return `${id} moved although it must not`;
    }
    const progress = PHASES.indexOf(phase) - PHASES.indexOf(old.phase);

    if (![0, 1, 2, -4].includes(progress) || (progress === 2 && !task)) {
      return `${id} skipped from ${old.phase} to ${phase}`;
    }

    if ((phase === 'IDLE') !== (task === null)) {
      return `${id} is ${phase} with the wrong task`;
    }

    if (old.task && task && old.task.id !== task.id) {
      return `${id} changed its task on the way`;
    }
    const target = ['TO_PICKUP', 'LOADING'].includes(phase)
      ? task?.pickup
      : task?.dropoff;

    if (task && robot.target !== target) {
      return `${id} lost its target`;
    }
  }

  return null;
}

function simulate(scenario: Scenario, seed: number) {
  const warehouse = buildWarehouse(scenario, seed);

  if (!warehouse) {
    return null;
  }
  const { grid, random, blocked, trips, robots } = warehouse;
  const simulation = new EngineSimulation(grid, robots);
  const startedAt = new Map<string, number>();
  const reported = new Set<string>();
  let created = 0;
  let queued = 0;
  let completed = 0;
  let slowest = 0;

  for (let tick = 1; tick <= TICKS; tick += 1) {
    if (queued < scenario.queue && random(1000) < scenario.tasksPerMille) {
      const trip = trips[random(trips.length)];

      if (trip) {
        created += 1;
        queued += 1;
        simulation.addTask({ id: String(created), ...trip });
      }
    }
    const before = new Map(simulation.state.map((robot) => [robot.id, robot]));
    const reserved = new Set(simulation.reservedCells.map(key));
    const result = simulation.advanceDeliveries();
    const { assignments, outcomes, phaseChanges, slowRobots } = result;
    const sentAside = outcomes.filter(({ robot }) => robot.refuge);
    const mayLeave = new Set([
      ...sentAside.map(({ robot }) => robot.id),
      ...assignments.map(({ robot }) => robot.id),
    ]);
    const violation =
      findViolation(blocked, before, simulation.state, mayLeave) ??
      sentAside
        .filter(({ newPath }) => newPath)
        .map(({ robot: { id, refuge } }) =>
          refuge && reserved.has(key(refuge))
            ? `${id} was sent to a reserved cell`
            : null,
        )
        .find((problem) => problem !== null);

    if (violation) {
      throw new Error(
        `Seed ${String(seed)}, tick ${String(tick)}: ${violation}`,
      );
    }
    const carried = simulation.state.filter(({ task }) => task).length;

    for (const { robot } of assignments) {
      queued -= 1;
      startedAt.set(robot.id, tick);
      reported.delete(robot.id);
    }

    for (const { robot, phase } of phaseChanges) {
      if (phase === 'IDLE') {
        completed += 1;
        slowest = Math.max(slowest, tick - (startedAt.get(robot.id) ?? 0));
      }
    }

    if (queued + carried + completed !== created) {
      throw new Error(`Seed ${String(seed)}: a task was lost`);
    }

    for (const { robot, alert } of outcomes) {
      if (alert) {
        reported.add(robot.id);
      }
    }

    for (const { id } of slowRobots) {
      reported.add(id);
    }

    for (const { id, task, mode } of simulation.state) {
      const age = tick - (startedAt.get(id) ?? tick);

      if (task && age > 400 && !reported.has(id)) {
        throw new Error(
          `Seed ${String(seed)}, tick ${String(tick)}: ${id} is stuck without an alert`,
        );
      }

      if (task) {
        slowest = Math.max(slowest, age);
      }

      if (random(1000) < (scenario.breakdownsPerMille ?? 0)) {
        simulation.setCondition(id, mode === 'FAULTY' ? ACTIVE : FAULTY);
      }
    }
  }

  return { completed, slowest };
}

const SEEDS = Array.from({ length: 12 }, (_, index) => index + 1);
const BUSY = { queue: 4, tasksPerMille: 1000 };
const OCCASIONAL = { queue: 4, tasksPerMille: 40 };

describe('seeded deliveries', () => {
  it.each<[string, Scenario]>([
    [
      '3 robots, one platform pair',
      { robots: 3, blockedPercent: 10, platforms: 1, ...BUSY },
    ],
    [
      '5 robots, one platform pair',
      { robots: 5, blockedPercent: 10, platforms: 1, ...BUSY },
    ],
    [
      '5 robots, two platform pairs',
      { robots: 5, blockedPercent: 10, platforms: 2, ...BUSY },
    ],
    [
      '5 robots, occasional tasks',
      { robots: 5, blockedPercent: 10, platforms: 2, ...OCCASIONAL },
    ],
    [
      '3 robots, narrow passages',
      { robots: 3, blockedPercent: 25, platforms: 2, ...BUSY },
    ],
    [
      '5 robots, narrow passages',
      { robots: 5, blockedPercent: 25, platforms: 2, ...BUSY },
    ],
  ])(
    'stay safe and never jam: %s',
    (_name, scenario) => {
      const results = SEEDS.flatMap((seed) => simulate(scenario, seed) ?? []);

      expect(results.length).toBeGreaterThan(SEEDS.length / 2);

      for (const { completed, slowest } of results) {
        expect(completed).toBeGreaterThan(30);
        expect(slowest).toBeLessThan(400);
      }
    },
    60_000,
  );

  it.each<[string, Scenario]>([
    [
      'a crowd of 25 robots',
      { robots: 25, blockedPercent: 10, platforms: 3, ...BUSY, queue: 20 },
    ],
    [
      'breakdowns and recoveries',
      {
        robots: 5,
        blockedPercent: 10,
        platforms: 2,
        ...BUSY,
        breakdownsPerMille: 3,
      },
    ],
    ['a maze', { robots: 5, blockedPercent: 35, platforms: 2, ...BUSY }],
  ])(
    'stay safe and report every jam: %s',
    (_name, scenario) => {
      const results = SEEDS.flatMap((seed) => simulate(scenario, seed) ?? []);

      expect(results.length).toBeGreaterThan(0);
      expect(results.some(({ completed }) => completed > 0)).toBe(true);
    },
    60_000,
  );

  it('repeat exactly', () => {
    const scenario = { robots: 5, blockedPercent: 15, platforms: 2, ...BUSY };

    expect(simulate(scenario, 5)).toEqual(simulate(scenario, 5));
  });
});
