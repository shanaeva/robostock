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
import { Grid, isAdjacentCell, isSameCell, type Cell } from './grid.js';
import type { EngineRobot } from './robot-state.js';

interface Scenario {
  robots: number;
  stations: number;
  blockedPercent: number;
  tasksPerMille: number;
  breakdownsPerMille?: number;
}

const SIZE = 16;
const BUSY_TICKS = 800;
const CALM_TICKS = 600;
const DELAY = 12;
const key = ({ x, y }: Cell) => `${String(x)}:${String(y)}`;

function buildWarehouse(scenario: Scenario, seed: number) {
  const random = createRandom(seed);
  const cells = Array.from({ length: SIZE * SIZE }, (_, index) =>
    at(index % SIZE, Math.floor(index / SIZE)),
  );
  const obstacles = cells.filter(() => random(100) < scenario.blockedPercent);
  const taken = new Set(obstacles.map(key));
  const take = () => {
    const free = cells.filter((cell) => !taken.has(key(cell)));
    const cell = free[random(free.length)] ?? at(0, 0);
    taken.add(key(cell));

    return cell;
  };
  const stations = Array.from({ length: scenario.stations }, take);
  const from = take();
  const to = take();
  const grid = new Grid(
    SIZE,
    SIZE,
    cells.filter((cell) => taken.has(key(cell))),
  );
  const trip = chooseApproachCells(grid, from, to);

  if (!trip) {
    return null;
  }
  const reachable = measureDistances(grid, trip.pickup);
  const area = cells.filter((cell) => reachable.has(grid.indexOf(cell)));
  const places = area.filter((cell) =>
    stations.some((station) => isAdjacentCell(station, cell)),
  );

  if (area.length < SIZE * 6 || places.length < scenario.robots + 2) {
    return null;
  }
  const starts = new Map<string, Cell>();

  while (starts.size < scenario.robots) {
    const cell = area[random(area.length)] ?? trip.pickup;
    starts.set(key(cell), cell);
  }
  const robots = [...starts.values()].map((cell, index) =>
    makeRobot(`robot-${String(index)}`, cell),
  );

  return { grid, random, stations, trip, taken, robots };
}

function findViolation(
  stations: readonly Cell[],
  blocked: ReadonlySet<string>,
  before: ReadonlyMap<string, EngineRobot>,
  after: readonly EngineRobot[],
): string | null {
  const cells = after.map(({ position }) => key(position));
  const goals = after.flatMap(({ phase, target }) =>
    phase === 'RETURNING_TO_CHARGER' && target ? [key(target)] : [],
  );

  if (new Set(cells).size !== cells.length) {
    return 'two robots share a cell';
  }

  if (cells.some((cell) => blocked.has(cell))) {
    return 'a robot stands on an object';
  }

  if (new Set(goals).size !== goals.length) {
    return 'two robots reserved one cell';
  }

  for (const robot of after) {
    const { id, phase, position, task, target } = robot;
    const old = before.get(id) ?? robot;
    const isResting = phase === 'PARKED' || phase === 'IDLE';
    const isParking = phase === 'PARKED' || phase === 'RETURNING_TO_CHARGER';
    const place = phase === 'PARKED' ? position : target;
    const isNearStation = stations.some(
      (station) => place && isAdjacentCell(station, place),
    );

    if (isParking && (!isNearStation || task)) {
      return `${id} is ${phase} in a wrong place or with a task`;
    }

    if (isResting && target) {
      return `${id} is ${phase} with a target`;
    }

    if (
      old.mode === 'FAULTY' &&
      (phase !== old.phase || !isSameCell(position, old.position))
    ) {
      return `${id} acted while broken`;
    }

    if (old.task && !task && old.phase !== 'UNLOADING') {
      return `${id} lost its task`;
    }
  }

  return null;
}

function simulate(scenario: Scenario, seed: number) {
  const warehouse = buildWarehouse(scenario, seed);

  if (!warehouse) {
    return null;
  }
  const { grid, random, stations, trip, taken, robots } = warehouse;
  const simulation = new EngineSimulation(grid, robots, {
    stations,
    parkingDelayTicks: DELAY,
  });
  const idleSince = new Map(robots.map(({ id }) => [id, 0]));
  let created = 0;
  let completed = 0;
  let trips = 0;
  let interrupted = 0;

  const fail = (problem: string) => {
    throw new Error(
      `Seed ${String(seed)}, tick ${String(simulation.tick)}: ${problem}`,
    );
  };
  const advance = () => {
    const before = new Map(simulation.state.map((robot) => [robot.id, robot]));
    const reserved = new Set(simulation.reservedCells.map(key));
    const { assignments, phaseChanges } = simulation.advanceDeliveries();
    const violation = findViolation(stations, taken, before, simulation.state);

    if (violation) {
      fail(violation);
    }

    for (const { robot, phase, target, task } of phaseChanges) {
      const { id } = robot;
      const waited = simulation.tick - (idleSince.get(id) ?? 0);

      if (phase === 'RETURNING_TO_CHARGER') {
        trips += 1;

        if (target && reserved.has(key(target))) {
          fail(`${id} parks on a cell that a delivery needs`);
        }
      }

      if (robot.phase === 'IDLE' && waited < DELAY) {
        fail(`${id} did not wait before parking`);
      }

      if (phase === 'IDLE') {
        idleSince.set(id, simulation.tick);
        completed += task ? 1 : 0;
      }
    }
    interrupted += assignments.filter(
      ({ robot: { id } }) => before.get(id)?.phase !== 'IDLE',
    ).length;
  };

  for (let tick = 0; tick < BUSY_TICKS; tick += 1) {
    if (random(1000) < scenario.tasksPerMille) {
      created += 1;
      simulation.addTask({ id: String(created), ...trip });
    }

    for (const { id, mode } of simulation.state) {
      if (random(1000) < (scenario.breakdownsPerMille ?? 0)) {
        simulation.setCondition(id, mode === 'FAULTY' ? ACTIVE : FAULTY);
      }
    }
    advance();
  }

  for (const { id, mode } of simulation.state) {
    if (mode === 'FAULTY') {
      simulation.setCondition(id, ACTIVE);
    }
  }

  for (let tick = 0; tick < CALM_TICKS; tick += 1) {
    advance();
  }
  const tripsBefore = trips;

  for (let tick = 0; tick < CALM_TICKS; tick += 1) {
    advance();
  }
  const tripsInCalm = trips - tripsBefore;

  const robotsWithWayToPark = simulation.state.filter(({ id, position }) => {
    const others = simulation.state.filter((other) => other.id !== id);
    const distances = measureDistances(
      grid,
      position,
      others.map((other) => other.position),
    );

    return stations.some((station) =>
      [...distances.keys()].some((index) =>
        isAdjacentCell(station, at(index % SIZE, Math.floor(index / SIZE))),
      ),
    );
  });

  return {
    seed,
    created,
    completed,
    trips,
    interrupted,
    waiting: simulation.state.filter(({ phase }) => phase === 'IDLE').length,
    unparked: robotsWithWayToPark.filter(({ phase }) => phase !== 'PARKED'),
    tripsAtTheEnd: tripsInCalm,
  };
}

const SEEDS = Array.from({ length: 20 }, (_, index) => index + 1);

describe('seeded parking', () => {
  it.each<[string, Scenario]>([
    [
      'a few robots and rare tasks',
      { robots: 3, stations: 3, blockedPercent: 8, tasksPerMille: 15 },
    ],
    [
      'many robots',
      { robots: 8, stations: 4, blockedPercent: 8, tasksPerMille: 30 },
    ],
    [
      'breakdowns',
      {
        robots: 4,
        stations: 3,
        blockedPercent: 8,
        tasksPerMille: 20,
        breakdownsPerMille: 4,
      },
    ],
  ])(
    'is safe, loses no task and ends next to the stations: %s',
    (_name, scenario) => {
      const results = SEEDS.flatMap((seed) => simulate(scenario, seed) ?? []);

      expect(results.length).toBeGreaterThan(SEEDS.length / 2);

      for (const result of results) {
        expect(result).toMatchObject({
          completed: result.created,
          unparked: [],
          tripsAtTheEnd: 0,
        });
      }
      expect(
        results.filter(({ waiting }) => waiting > 0).length,
      ).toBeLessThanOrEqual(1);
      expect(results.some(({ interrupted }) => interrupted > 0)).toBe(true);
      expect(results.every(({ trips }) => trips > 0)).toBe(true);
    },
    60_000,
  );

  it('is safe in narrow passages', () => {
    const scenario = {
      robots: 5,
      stations: 4,
      blockedPercent: 25,
      tasksPerMille: 20,
      breakdownsPerMille: 2,
    };
    const results = SEEDS.flatMap((seed) => simulate(scenario, seed) ?? []);

    expect(results.length).toBeGreaterThan(3);
    expect(results.some(({ completed }) => completed > 0)).toBe(true);
  }, 60_000);

  it('repeats exactly', () => {
    const scenario = {
      robots: 5,
      stations: 3,
      blockedPercent: 10,
      tasksPerMille: 20,
    };
    const results = SEEDS.map((seed) => simulate(scenario, seed));

    expect(SEEDS.map((seed) => simulate(scenario, seed))).toEqual(results);
  }, 60_000);
});
