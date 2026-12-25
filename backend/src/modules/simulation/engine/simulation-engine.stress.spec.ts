import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  createRandom,
  EngineSimulation,
  FAULTY,
  makeRobot,
  makeTraveller,
} from '../../../../test/engine-fixture.js';
import { findPath } from './find-path.js';
import { Grid, type Cell } from './grid.js';
import type { EngineRobot } from './robot-state.js';
import { STALLED_AFTER_TICKS } from './simulation-engine.js';

interface Scenario {
  width: number;
  height: number;
  robots: number;
  blockedPercent: number;
  ticks: number;
  parked?: number;
  breakdownPerMille?: number;
}

const SILENT_STALL_TICKS = 300;
const key = ({ x, y }: Cell) => `${String(x)}:${String(y)}`;

function buildWorld(
  { width, height, robots, blockedPercent, parked = 0 }: Scenario,
  seed: number,
) {
  const random = createRandom(seed);
  const cells = Array.from({ length: width * height }, (_, index) =>
    at(index % width, Math.floor(index / width)),
  );
  const blocked = cells.filter(() => random(100) < blockedPercent);
  const blockedKeys = new Set(blocked.map(key));
  const free = cells.filter((cell) => !blockedKeys.has(key(cell)));
  const grid = new Grid(width, height, blocked);
  let area: Cell[] = [];

  for (let rest = free; rest.length > area.length;) {
    const [start] = rest;
    const reachable = rest.filter(
      (cell) => start && findPath(grid, start, cell) !== null,
    );
    rest = rest.filter((cell) => !reachable.includes(cell));
    area = reachable.length > area.length ? reachable : area;
  }
  const pick = (options: readonly Cell[]): Cell => {
    const cell = options[random(options.length)];

    if (!cell) {
      throw new Error('There is no cell to pick.');
    }

    return cell;
  };
  const spots = [...area];
  const takeSpot = (): Cell => {
    const [cell] = spots.splice(random(spots.length), 1);

    return pick(cell ? [cell] : []);
  };
  const fleet: EngineRobot[] = [
    ...Array.from({ length: robots }, (_, index) =>
      makeTraveller(`robot-${String(index)}`, takeSpot(), pick(area), {
        assignedTick: 0,
      }),
    ),
    ...Array.from({ length: parked }, (_, index) =>
      makeRobot(`parked-${String(index)}`, takeSpot()),
    ),
  ];

  return { grid, blockedKeys, fleet, random, pickTarget: () => pick(area) };
}

function findViolation(
  { width, height }: Scenario,
  blockedKeys: ReadonlySet<string>,
  before: readonly EngineRobot[],
  after: readonly EngineRobot[],
  givingWay: ReadonlySet<string> = new Set(),
): string | null {
  const previous = new Map(before.map((robot) => [robot.id, robot]));
  const occupied = new Map(before.map((robot) => [key(robot.position), robot]));
  const taken = new Set<string>();

  if (after.length !== before.length) {
    return 'a robot disappeared';
  }

  for (const { id, position, mode, waitReason, waitingSinceTick } of after) {
    const old = previous.get(id);
    const { x, y } = position;

    if (!old) {
      return `${id} appeared from nowhere`;
    }
    const distance =
      Math.abs(x - old.position.x) + Math.abs(y - old.position.y);

    if (x < 0 || x >= width || y < 0 || y >= height) {
      return `${id} left the map`;
    }

    if (blockedKeys.has(key(position))) {
      return `${id} entered a blocked cell`;
    }

    if (distance > 1) {
      return `${id} jumped`;
    }

    const mayMove =
      old.mode !== 'FAULTY' && (old.phase !== 'IDLE' || givingWay.has(id));

    if (distance === 1 && !mayMove) {
      return `${id} moved although it must not`;
    }

    if (taken.has(key(position))) {
      return `${id} shares a cell`;
    }
    taken.add(key(position));

    const other = occupied.get(key(position));
    const otherNow = after.find((robot) => robot.id === other?.id);

    if (
      distance === 1 &&
      otherNow &&
      key(otherNow.position) === key(old.position)
    ) {
      return `${id} swapped cells`;
    }
    const isWaiting = mode === 'WAITING';

    if (
      isWaiting !== (waitReason !== null) ||
      isWaiting !== (waitingSinceTick !== null)
    ) {
      return `${id} has an inconsistent wait`;
    }

    if (isWaiting && distance === 1) {
      return `${id} moved while waiting`;
    }
  }

  return null;
}

function simulate(scenario: Scenario, seed: number, isShuffled = false) {
  const world = buildWorld(scenario, seed);
  const { grid, blockedKeys, fleet, random, pickTarget } = world;
  const simulation = new EngineSimulation(
    grid,
    isShuffled ? fleet.toReversed() : fleet,
  );
  const lastProgress = new Map<string, number>();
  const lastAlert = new Map<string, number>();
  const history: string[] = [];
  let arrivals = 0;
  let alerts = 0;

  for (let tick = 1; tick <= scenario.ticks; tick += 1) {
    const before = simulation.state;

    const { outcomes, slowRobots } = simulation.advanceDeliveries();
    const alerted = [
      ...outcomes.filter(({ alert }) => alert).map(({ robot }) => robot),
      ...slowRobots,
    ];

    for (const { id } of alerted) {
      alerts += 1;
      lastAlert.set(id, tick);
    }
    const givingWay = new Set(
      outcomes.filter(({ robot }) => robot.refuge).map(({ robot }) => robot.id),
    );
    const after = simulation.state;
    const violation = findViolation(
      scenario,
      blockedKeys,
      before,
      after,
      givingWay,
    );

    if (violation) {
      throw new Error(
        `Seed ${String(seed)}, tick ${String(tick)}: ${violation}`,
      );
    }
    const travellers = after
      .filter(({ phase }) => phase !== 'IDLE')
      .toSorted((a, b) => (a.id < b.id ? -1 : 1));
    history.push(travellers.map(({ position }) => key(position)).join(' '));

    for (const { id, position, target, mode } of travellers) {
      if (target && key(position) === key(target)) {
        arrivals += 1;
        lastProgress.set(id, tick);
        simulation.sendTo(id, pickTarget());
      }
      const isBreakingDown =
        random(1000) < (scenario.breakdownPerMille ?? 0) && mode !== 'FAULTY';

      if (isBreakingDown) {
        simulation.setCondition(id, FAULTY);
      } else if (mode === 'FAULTY' && random(100) < 2) {
        simulation.setCondition(id, ACTIVE);
        lastProgress.set(id, tick);
      }
      const progressTick = lastProgress.get(id) ?? 0;

      if (
        mode !== 'FAULTY' &&
        tick - progressTick > SILENT_STALL_TICKS &&
        (lastAlert.get(id) ?? -1) < progressTick
      ) {
        throw new Error(
          `Seed ${String(seed)}, tick ${String(tick)}: ${id} is stuck without an alert`,
        );
      }
    }
  }

  return { arrivals, alerts, history };
}

const seeds = (count: number) =>
  Array.from({ length: count }, (_, index) => index + 1);

const MVP: Scenario = {
  width: 20,
  height: 20,
  robots: 5,
  blockedPercent: 10,
  ticks: 5000,
};

describe('seeded simulations', () => {
  it.each(seeds(10))(
    'stays safe on an MVP-sized warehouse (seed %i)',
    (seed) => {
      const { arrivals } = simulate(MVP, seed);

      expect(arrivals).toBeGreaterThan(MVP.robots * 10);
    },
    20_000,
  );

  it.each<[string, Scenario]>([
    ['an empty warehouse', { ...MVP, blockedPercent: 0, ticks: 3000 }],
    ['narrow passages', { ...MVP, blockedPercent: 30, ticks: 3000 }],
    ['parked robots in the way', { ...MVP, parked: 6, ticks: 3000 }],
    [
      'breakdowns and recoveries',
      { ...MVP, breakdownPerMille: 5, ticks: 3000 },
    ],
    [
      'a crowded floor',
      { width: 10, height: 10, robots: 20, blockedPercent: 5, ticks: 2000 },
    ],
    [
      'a floor that is almost full',
      { width: 6, height: 6, robots: 30, blockedPercent: 0, ticks: 1000 },
    ],
    [
      'a large warehouse',
      { width: 36, height: 32, robots: 20, blockedPercent: 15, ticks: 2000 },
    ],
  ])(
    'stays safe and either progresses or reports a jam with %s',
    (_name, scenario) => {
      for (const seed of seeds(5)) {
        const { arrivals, alerts } = simulate(scenario, seed);

        expect(arrivals + alerts).toBeGreaterThan(0);
      }
    },
    60_000,
  );

  it('repeats the same run exactly', () => {
    const scenario = { ...MVP, breakdownPerMille: 5, ticks: 2000 };

    expect(simulate(scenario, 42)).toEqual(simulate(scenario, 42));
  });

  it('does not depend on the order the robots are loaded in', () => {
    const scenario = { ...MVP, robots: 12, ticks: 2000 };

    expect(simulate(scenario, 7, true).history).toEqual(
      simulate(scenario, 7).history,
    );
  });

  it('keeps every robot busy on an open floor', () => {
    const scenario = { ...MVP, robots: 3, blockedPercent: 0, ticks: 5000 };
    const { arrivals, alerts } = simulate(scenario, 3);

    expect(arrivals).toBeGreaterThan(900);
    expect(alerts).toBe(0);
  });

  it('reports robots that jam on an overcrowded floor', () => {
    const scenario = {
      width: 6,
      height: 6,
      robots: 34,
      blockedPercent: 0,
      ticks: 1000,
    };

    expect(simulate(scenario, 1).alerts).toBeGreaterThan(0);
  });

  it('checks safety with a check that can fail', () => {
    const robot = makeTraveller('a', at(1, 1), at(3, 3));
    const other = makeTraveller('b', at(2, 1), at(3, 3));
    const check = (first: Cell, second = at(2, 1), blocked: string[] = []) =>
      findViolation(
        MVP,
        new Set(blocked),
        [robot, other],
        [
          { ...robot, position: first },
          { ...other, position: second },
        ],
      );

    expect(check(at(1, 2))).toBeNull();
    expect(check(at(2, 1), at(3, 1))).toBeNull();
    expect(check(at(2, 1))).toBe('b shares a cell');
    expect(check(at(2, 1), at(1, 1))).toBe('a swapped cells');
    expect(check(at(2, 2))).toBe('a jumped');
    expect(check(at(1, 2), at(2, 1), ['1:2'])).toBe('a entered a blocked cell');
    expect(check(at(-1, 1))).toBe('a left the map');
    expect(STALLED_AFTER_TICKS).toBeLessThan(SILENT_STALL_TICKS);
  });
});
