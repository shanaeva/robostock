import { describe, expect, it } from 'vitest';
import {
  at,
  EngineSimulation,
  FAULTY,
  makeRobot,
  makeTraveller,
  parseMap,
  waiting,
  type RobotOptions,
} from '../../../../test/engine-fixture.js';
import { isSameCell, type Cell } from './grid.js';
import type { EngineRobot } from './robot-state.js';
import { HOLD_LIMIT_TICKS, planTraffic } from './traffic-manager.js';

const START = 10;
const DUE = START + 3;

const stuck = (
  id: string,
  position: Cell,
  target: Cell,
  nextStep: Cell,
  assignedTick: number,
) =>
  makeTraveller(id, position, target, {
    nextStep,
    assignedTick,
    condition: waiting(START),
  });

function plan(
  rows: readonly string[],
  robots: readonly EngineRobot[],
  { tick = DUE, reservedCells = [] as readonly Cell[] } = {},
) {
  const { grid } = parseMap(...rows);
  const { newPaths, steps, refused } = planTraffic({
    tick,
    grid,
    robots,
    reservedCells,
  });

  return {
    paths: Object.fromEntries(newPaths),
    refuges: Object.fromEntries(
      steps
        .filter(({ robot }) => robot.refuge)
        .map(({ robot }) => [robot.id, robot.refuge]),
    ),
    refused: Object.fromEntries(
      refused.map(({ robot, reason }) => [robot.id, reason]),
    ),
  };
}

describe('stepping aside', () => {
  const pocket = ['##.##', '.....'];
  const senior = stuck('a', at(0, 1), at(4, 1), at(1, 1), 1);
  const junior = stuck('b', at(1, 1), at(0, 1), at(0, 1), 5);
  const pathToPocket = [at(2, 1), at(2, 0)];

  it('sends the younger delivery to the nearest cell off the route', () => {
    const result = plan(pocket, [senior, junior]);

    expect(result.paths).toEqual({ b: pathToPocket });
    expect(result.refuges).toEqual({ b: at(2, 0) });
  });

  it('keeps the task, target and phase of the robot', () => {
    const { grid } = parseMap(...pocket);
    const { steps } = planTraffic({
      tick: DUE,
      grid,
      robots: [senior, junior],
    });

    expect(steps.find(({ robot }) => robot.id === 'b')?.robot).toEqual({
      ...junior,
      refuge: at(2, 0),
    });
  });

  it('gives the same answer for any order of robots', () => {
    expect(plan(pocket, [junior, senior])).toEqual(
      plan(pocket, [senior, junior]),
    );
  });

  it('falls back to the older delivery when the younger one is boxed in', () => {
    const boxedJunior = { ...senior, assignedTick: 5 };
    const freeSenior = { ...junior, assignedTick: 1 };

    expect(plan(pocket, [boxedJunior, freeSenior]).paths).toEqual({
      b: pathToPocket,
    });
  });

  it('does nothing when nobody can make way', () => {
    const result = plan(
      ['.....'],
      [
        stuck('a', at(1, 0), at(4, 0), at(2, 0), 1),
        stuck('b', at(2, 0), at(0, 0), at(1, 0), 5),
      ],
    );

    expect(result.paths).toEqual({});
  });

  it.each([START + 1, START + 2, START + 4, START + 5])(
    'is not asked for at tick %i',
    (tick) => {
      expect(plan(pocket, [senior, junior], { tick }).paths).toEqual({});
    },
  );

  it('is not needed when there is a detour', () => {
    const { paths, refuges } = plan(
      ['.....', '.....'],
      [senior, makeRobot('b', at(1, 1))],
    );

    expect(Object.keys(paths)).toEqual(['a']);
    expect(refuges).toEqual({});
  });

  it('is asked of an idle robot', () => {
    const result = plan(pocket, [senior, makeRobot('b', at(1, 1))]);

    expect(result.paths).toEqual({ b: pathToPocket });
    expect(result.refuges).toEqual({ b: at(2, 0) });
  });

  it('is asked of an idle robot that stands on the target', () => {
    const result = plan(
      ['.....'],
      [stuck('a', at(1, 0), at(2, 0), at(2, 0), 1), makeRobot('b', at(2, 0))],
    );

    expect(result.paths).toEqual({ b: [at(3, 0)] });
  });

  it('prefers an idle robot to one with a delivery', () => {
    const { paths } = plan(
      ['##.##.#', '.......'],
      [
        stuck('a', at(0, 1), at(6, 1), at(1, 1), 1),
        {
          ...stuck('b', at(1, 1), at(0, 1), at(0, 1), 5),
          ...waiting(START + 1),
        },
        makeRobot('c', at(4, 1)),
      ],
    );

    expect(Object.keys(paths)).toEqual(['c']);
  });

  it.each<[string, RobotOptions]>([
    ['a faulty robot', { condition: FAULTY }],
    ['a loading robot', { phase: 'LOADING' }],
    ['an unloading robot', { phase: 'UNLOADING' }],
    ['a robot that is moving', { phase: 'TO_PICKUP', nextStep: at(2, 1) }],
    [
      'an idle robot that is already stepping aside',
      { refuge: at(2, 0), nextStep: at(2, 1) },
    ],
  ])('is never asked of %s', (_name, options) => {
    const blocker = makeRobot('b', at(1, 1), { target: at(4, 1), ...options });

    expect(plan(pocket, [senior, blocker]).paths).toEqual({});
  });

  describe('towards a suitable cell', () => {
    it('never stops where an unfinished task needs the cell', () => {
      expect(
        plan(['##..#', '.....'], [senior, junior], {
          reservedCells: [at(2, 0)],
        }).paths,
      ).toEqual({ b: [at(2, 1), at(2, 0), at(3, 0)] });
      expect(
        plan(pocket, [senior, junior], { reservedCells: [at(2, 0)] }).paths,
      ).toEqual({});
    });

    it('ignores reserved cells outside the map', () => {
      expect(
        plan(pocket, [senior, junior], { reservedCells: [at(-1, 5)] }).paths,
      ).toEqual({ b: pathToPocket });
    });

    it('never passes through another robot', () => {
      expect(
        plan(pocket, [
          senior,
          junior,
          makeRobot('c', at(2, 1), { condition: FAULTY }),
        ]).paths,
      ).toEqual({});
    });

    it('sends two robots to different cells', () => {
      const rows = ['##.##.##', '........', '##.##.##'];
      const { paths } = plan(rows, [
        stuck('a', at(0, 1), at(3, 1), at(1, 1), 1),
        stuck('b', at(1, 1), at(0, 1), at(0, 1), 5),
        stuck('y', at(7, 1), at(4, 1), at(6, 1), 2),
        stuck('z', at(6, 1), at(7, 1), at(7, 1), 6),
      ]);

      expect(paths).toEqual({
        b: [at(2, 1), at(2, 0)],
        z: [at(5, 1), at(5, 0)],
      });
    });
  });

  it('looks for a way around a faulty robot first', () => {
    const { paths } = plan(
      ['...', '...', '#.#'],
      [
        stuck('a', at(0, 0), at(2, 0), at(0, 1), 1),
        makeRobot('f', at(1, 0), { condition: FAULTY }),
        makeRobot('i', at(1, 1)),
      ],
    );

    expect(paths).toEqual({ i: [at(1, 2)] });
  });

  it('never asks a faulty robot behind a boxed-in one', () => {
    const { paths } = plan(
      ['.....'],
      [
        stuck('a', at(0, 0), at(1, 0), at(1, 0), 1),
        makeRobot('b', at(1, 0)),
        makeRobot('f', at(2, 0), { condition: FAULTY }),
      ],
    );

    expect(paths).toEqual({});
  });

  describe('when boxed in', () => {
    it('asks the robot behind first', () => {
      const { paths } = plan(
        ['####.##', '.......'],
        [
          stuck('a', at(0, 1), at(2, 1), at(1, 1), 1),
          stuck('b', at(1, 1), at(0, 1), at(0, 1), 5),
          stuck('c', at(2, 1), at(0, 1), at(1, 1), 9),
        ],
      );

      expect(paths).toEqual({ c: [at(3, 1)] });
    });

    it('lets an idle robot out of a dead end', () => {
      const { paths } = plan(
        ['#.#', '#.#', '...'],
        [stuck('a', at(1, 1), at(1, 0), at(1, 0), 1), makeRobot('b', at(1, 0))],
      );

      expect(paths).toEqual({ a: [at(1, 2), at(2, 2)] });
    });
  });

  describe('while holding', () => {
    const makeHolder = (since: number | null, target = at(4, 1)) =>
      makeTraveller('h', at(2, 0), target, {
        refuge: at(2, 0),
        assignedTick: 1,
        ...(since !== null && { condition: waiting(since, 'LOWER_PRIORITY') }),
      });
    const parked = makeRobot('p', at(4, 1), { phase: 'LOADING' });

    it('continues as soon as the way is clear', () => {
      const result = plan(pocket, [makeHolder(null)], { tick: 11 });

      expect(result.paths).toEqual({ h: [at(2, 1), at(3, 1), at(4, 1)] });
      expect(result.refuges).toEqual({});
    });

    it.each([11, 12, 13, START + HOLD_LIMIT_TICKS - 1])(
      'waits for an occupied target at tick %i',
      (tick) => {
        const result = plan(pocket, [makeHolder(START), parked], { tick });

        expect(result.paths).toEqual({});
        expect(result.refused).toEqual({ h: 'LOWER_PRIORITY' });
      },
    );

    it('tries anyway after holding for long', () => {
      const tick = START + HOLD_LIMIT_TICKS;

      expect(plan(pocket, [makeHolder(START), parked], { tick }).paths).toEqual(
        { h: [at(2, 1), at(3, 1), at(4, 1)] },
      );
    });

    it('asks younger and idle robots in the way at any tick', () => {
      const result = plan(
        ['##.##', '.....', '##.##'],
        [makeHolder(START), makeRobot('p', at(3, 1))],
        { tick: START + 1 },
      );

      expect(Object.keys(result.paths)).toEqual(['p']);
    });

    it('does not ask older deliveries', () => {
      const older = stuck('o', at(3, 1), at(0, 1), at(2, 1), 0);

      expect(
        plan(pocket, [makeHolder(START), older], { tick: START + 1 }).paths,
      ).toEqual({});
    });
  });

  describe('in favour of an older delivery that holds for the same cell', () => {
    const target = at(2, 2);
    const rows = ['...', '...', '...'];
    const makeOlder = (since: number, cell = target) =>
      makeTraveller('o', at(0, 0), cell, {
        refuge: at(0, 0),
        assignedTick: 1,
        condition: waiting(since, 'LOWER_PRIORITY'),
      });
    const younger = makeTraveller('y', at(2, 1), target, {
      nextStep: target,
      assignedTick: 5,
    });

    it('does not take the cell first', () => {
      const result = plan(rows, [makeOlder(START), younger], { tick: 11 });

      expect(result.refused).toEqual({ y: 'LOWER_PRIORITY' });
      expect(result.paths).toHaveProperty('o');
    });

    it('does not leave its own refuge first', () => {
      const holder = { ...younger, refuge: younger.position, nextStep: null };
      const result = plan(rows, [makeOlder(START), holder], { tick: 11 });

      expect(Object.keys(result.paths)).toEqual(['o']);
    });

    it.each<[string, EngineRobot, EngineRobot]>([
      ['the older one has held for too long', makeOlder(-5), younger],
      ['it is older itself', makeOlder(START), { ...younger, assignedTick: 0 }],
      ['the cells differ', makeOlder(START, at(0, 2)), younger],
    ])('goes ahead when %s', (_name, older, robot) => {
      expect(plan(rows, [older, robot], { tick: 11 }).refused).toEqual({});
    });
  });
});

describe('several robots', () => {
  function simulate(
    rows: readonly string[],
    trips: Readonly<Record<string, [target: string, assignedTick: number]>>,
    idle: readonly string[] = [],
  ) {
    const { grid, find } = parseMap(...rows);

    return new EngineSimulation(grid, [
      ...Object.entries(trips).map(([id, [target, assignedTick]]) =>
        makeTraveller(id, find(id), find(target), { assignedTick }),
      ),
      ...idle.map((id) => makeRobot(id, find(id))),
    ]);
  }

  const hasArrived = ({ position, target }: EngineRobot) =>
    target !== null && isSameCell(position, target);

  it('pass each other in a corridor with a single pocket', () => {
    const simulation = simulate(['###.####', 'A.a..b.B'], {
      a: ['B', 1],
      b: ['A', 2],
    });

    simulation.advanceUntilArrival(60);

    expect(simulation.get('a').position).toEqual(at(7, 1));
    expect(simulation.get('b').position).toEqual(at(0, 1));
  });

  it('leave a dead end one after another', () => {
    const simulation = simulate(['a#...', 'b..dA', 'c#...'], {
      a: ['A', 1],
      b: ['a', 2],
      d: ['b', 3],
    });

    simulation.advanceUntilArrival(100);

    expect(['a', 'b', 'd'].map((id) => hasArrived(simulation.get(id)))).toEqual(
      [true, true, true],
    );
  });

  it('dissolve a ring of four', () => {
    const simulation = simulate(['....', '.ab.', '.dc.', '....'], {
      a: ['b', 1],
      b: ['c', 2],
      c: ['d', 3],
      d: ['a', 4],
    });

    simulation.advanceUntilArrival(60);

    expect(simulation.state.every(hasArrived)).toBe(true);
  });

  it('clear an idle robot from the only corridor', () => {
    const simulation = simulate(['##.##', 'ai..A'], { a: ['A', 1] }, ['i']);

    simulation.advanceUntilArrival(30);

    expect(simulation.get('a').position).toEqual(at(4, 1));
    expect(simulation.get('i')).toMatchObject({
      position: at(2, 0),
      phase: 'IDLE',
      mode: 'ACTIVE',
      refuge: null,
    });
  });

  it('let an idle robot out backwards when others close the way ahead', () => {
    const rows = [
      '.........',
      '.#.#.#.#.',
      '.#..aiB#.',
      '.#.#.#.#.',
      '.........',
    ];
    const { grid, find } = parseMap(...rows);
    const simulation = new EngineSimulation(grid, [
      makeTraveller('a', find('a'), find('B'), { assignedTick: 1 }),
      makeRobot('i', find('i')),
      makeRobot('n', at(6, 1)),
      makeRobot('s', at(6, 3)),
    ]);

    simulation.advanceUntilArrival(60);

    expect(simulation.get('a').position).toEqual(find('B'));
  });

  it('let an idle robot out although another one closes its way out', () => {
    const simulation = simulate(['..###', '.caiA', '..###'], { a: ['A', 1] }, [
      'c',
      'i',
    ]);

    simulation.advanceUntilArrival(60);

    expect(simulation.get('a').position).toEqual(at(4, 1));
  });

  it('do not push a faulty robot out of the way', () => {
    const simulation = simulate(['##.##', 'ai..A'], { a: ['A', 1] }, ['i']);
    simulation.advance();
    simulation.setCondition('i', FAULTY);

    for (let tick = 0; tick < 40; tick += 1) {
      simulation.advance();
    }

    expect(simulation.get('i').position).toEqual(at(1, 1));
    expect(simulation.get('a')).toMatchObject({
      position: at(0, 1),
      waitReason: 'FAULTY_ROBOT_BLOCKING',
    });
  });
});
