import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  EngineSimulation,
  FAULTY,
  makeRobot,
  makeTraveller,
  parseMap,
  waiting,
  type RobotOptions,
} from '../../../../test/engine-fixture.js';
import { Grid, isSameCell } from './grid.js';
import { runTick, STALLED_AFTER_TICKS } from './simulation-engine.js';

const grid = new Grid(6, 6);

function simulateMap(
  rows: readonly string[],
  routes: Readonly<Record<string, string>>,
  parked: readonly string[] = [],
  parkedOptions: RobotOptions = {},
) {
  const { grid: map, find } = parseMap(...rows);

  return new EngineSimulation(map, [
    ...Object.entries(routes).map(([id, target]) =>
      makeTraveller(id, find(id), find(target)),
    ),
    ...parked.map((id) => makeRobot(id, find(id), parkedOptions)),
  ]);
}

describe('runTick', () => {
  it('moves a robot by one cell along a new route', () => {
    const robot = makeTraveller('a', at(0, 0), at(3, 0));

    expect(runTick({ tick: 1, grid, robots: [robot] })).toEqual([
      {
        ...ACTIVE,
        robot,
        position: at(1, 0),
        newPath: [at(1, 0), at(2, 0), at(3, 0)],
        alert: null,
      },
    ]);
  });

  it('moves a robot along its existing route', () => {
    const robot = makeTraveller('a', at(0, 0), at(3, 0), {
      nextStep: at(0, 1),
    });

    expect(runTick({ tick: 1, grid, robots: [robot] })).toEqual([
      { ...ACTIVE, robot, position: at(0, 1), newPath: null, alert: null },
    ]);
  });

  it('keeps a refused robot in place and makes it wait', () => {
    const robot = makeTraveller('a', at(0, 0), at(3, 0), {
      nextStep: at(1, 0),
    });
    const parked = makeRobot('b', at(1, 0));

    expect(runTick({ tick: 8, grid, robots: [robot, parked] })).toEqual([
      { ...waiting(8), robot, position: at(0, 0), newPath: null, alert: null },
    ]);
  });

  it('lets a waiting robot continue when the cell is free', () => {
    const robot = makeTraveller('a', at(0, 0), at(3, 0), {
      nextStep: at(1, 0),
      condition: waiting(5),
    });

    expect(runTick({ tick: 7, grid, robots: [robot] })).toEqual([
      { ...ACTIVE, robot, position: at(1, 0), newPath: null, alert: null },
    ]);
  });

  it('gives the cell to the robot that has waited longer', () => {
    const robots = [
      makeTraveller('a', at(1, 2), at(5, 2), { nextStep: at(2, 2) }),
      makeTraveller('b', at(2, 1), at(2, 5), {
        nextStep: at(2, 2),
        condition: waiting(4, 'LOWER_PRIORITY'),
      }),
    ];

    expect(runTick({ tick: 5, grid, robots })).toMatchObject([
      { position: at(1, 2), ...waiting(5, 'LOWER_PRIORITY') },
      { position: at(2, 2), ...ACTIVE },
    ]);
  });

  it('reports a robot without any way to its target', () => {
    const { grid: map, find } = parseMap('a#T');
    const robots = [makeTraveller('a', find('a'), find('T'))];

    expect(runTick({ tick: 3, grid: map, robots })).toMatchObject([
      { ...waiting(3, 'NO_PATH'), position: at(0, 0), newPath: null },
    ]);
  });

  it.each([
    ['an idle robot', makeRobot('a', at(0, 0))],
    ['an arrived robot', makeTraveller('a', at(1, 1), at(1, 1))],
    [
      'a faulty robot',
      makeTraveller('a', at(0, 0), at(3, 0), { condition: FAULTY }),
    ],
    [
      'a loading robot',
      makeTraveller('a', at(0, 0), at(3, 0), { phase: 'LOADING' }),
    ],
  ])('reports nothing about %s', (_name, robot) => {
    expect(runTick({ tick: 1, grid, robots: [robot] })).toEqual([]);
  });

  it('reports robots in the same order whatever order they come in', () => {
    const robots = ['c', 'a', 'b', 'd'].map((id, index) =>
      makeTraveller(id, at(index, 0), at(index, 4)),
    );
    const outcomes = runTick({ tick: 1, grid, robots });

    expect(outcomes.map(({ robot }) => robot.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(runTick({ tick: 1, grid, robots: robots.toReversed() })).toEqual(
      outcomes,
    );
  });

  it('does not change its input', () => {
    const robots = [
      makeTraveller('b', at(0, 0), at(3, 0)),
      makeTraveller('a', at(1, 0), at(0, 0), { nextStep: at(0, 0) }),
    ];
    const snapshot = structuredClone(robots);

    runTick({ tick: 1, grid, robots });

    expect(robots).toEqual(snapshot);
  });

  describe('alerts', () => {
    const makeStalled = (
      waitedTicks: number,
      blocker: 'faulty' | 'loading' | 'opposing',
    ) => {
      const tick = 100;
      const condition = waiting(tick - waitedTicks);
      const robot = makeTraveller('a', at(0, 0), at(1, 0), {
        nextStep: at(1, 0),
        condition,
      });
      const blockers = {
        faulty: makeRobot('b', at(1, 0), { condition: FAULTY }),
        loading: makeRobot('b', at(1, 0), { phase: 'LOADING' }),
        opposing: makeTraveller('b', at(1, 0), at(0, 0), {
          nextStep: at(0, 0),
          condition,
        }),
      };

      return runTick({ tick, grid, robots: [robot, blockers[blocker]] }).map(
        ({ robot: { id }, alert }) => [id, alert],
      );
    };

    it.each([
      ['loading', [['a', 'STARVATION']]],
      ['faulty', [['a', 'BLOCKED_BY_FAULTY_ROBOT']]],
      [
        'opposing',
        [
          ['a', 'DEADLOCK'],
          ['b', 'DEADLOCK'],
        ],
      ],
    ] as const)('reports a long wait for an %s robot', (blocker, expected) => {
      expect(makeStalled(STALLED_AFTER_TICKS, blocker)).toEqual(expected);
    });

    it.each([1, STALLED_AFTER_TICKS - 1, STALLED_AFTER_TICKS + 1])(
      'stays silent after %i ticks of waiting',
      (waitedTicks) => {
        expect(makeStalled(waitedTicks, 'loading')).toEqual([['a', null]]);
      },
    );

    it('reports a rotation that cannot be resolved as a deadlock', () => {
      const cells = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
      const robots = cells.map((cell, index) => {
        const next = cells[(index + 1) % 4] ?? cell;

        return makeTraveller(String(index), cell, next, {
          nextStep: next,
          condition: waiting(0, 'CYCLE_REJECTED'),
        });
      });

      expect(
        runTick({ tick: STALLED_AFTER_TICKS, grid, robots }).map(
          ({ alert }) => alert,
        ),
      ).toEqual(['DEADLOCK', 'DEADLOCK', 'DEADLOCK', 'DEADLOCK']);
    });

    it('reports a robot that keeps losing the cell to others', () => {
      const robots = [
        makeTraveller('a', at(1, 0), at(3, 0), {
          nextStep: at(2, 0),
          condition: waiting(0),
        }),
        makeTraveller('b', at(2, 1), at(2, 0), {
          nextStep: at(2, 0),
          condition: waiting(0),
        }),
      ];
      const tick = STALLED_AFTER_TICKS;

      expect(runTick({ tick, grid, robots })).toMatchObject([
        { alert: null },
        { alert: 'STARVATION', waitReason: 'LOWER_PRIORITY' },
      ]);
    });

    it('reports a target that becomes unreachable during a wait', () => {
      const { grid: map, find } = parseMap('a#T');
      const alertsAt = (tick: number, reason: 'NO_PATH' | 'CELL_OCCUPIED') =>
        runTick({
          tick,
          grid: map,
          robots: [
            makeTraveller('a', find('a'), find('T'), {
              condition: waiting(0, reason),
            }),
          ],
        }).map(({ alert }) => alert);

      expect(alertsAt(3, 'CELL_OCCUPIED')).toEqual(['UNREACHABLE_TARGET']);
      expect(alertsAt(3, 'NO_PATH')).toEqual([null]);
      expect(alertsAt(STALLED_AFTER_TICKS, 'NO_PATH')).toEqual([null]);
    });

    it('reports an unreachable target at once and only once', () => {
      const simulation = simulateMap(['a#T'], { a: 'T' });
      const alerts = Array.from({ length: 60 }, () => simulation.advance())
        .flat()
        .map(({ alert }) => alert);

      expect(alerts[0]).toBe('UNREACHABLE_TARGET');
      expect(alerts.slice(1).every((alert) => alert === null)).toBe(true);
    });
  });
});

describe('several ticks', () => {
  it('brings a robot to its target by the shortest route and stops there', () => {
    const simulation = simulateMap(['a....', '####.', 'T....'], { a: 'T' });

    simulation.advanceUntilArrival(100);

    expect(simulation.tick).toBe(10);
    expect(simulation.advance()).toEqual([]);
    expect(simulation.get('a').position).toEqual(at(0, 2));
  });

  it('brings a column of robots forward without gaps', () => {
    const simulation = simulateMap(['cba.CBA'], { a: 'A', b: 'B', c: 'C' });

    simulation.advanceUntilArrival(100);

    expect(simulation.tick).toBe(4);
  });

  it.each([
    ['a four-way intersection', ['##a##', '##.##', 'd...D', '##.##', '##A##']],
    ['an open floor', ['a...B', '.....', 'D...c', '.....', 'b...A', 'C...d']],
  ])('gets every robot across %s', (_name, rows) => {
    const letters = rows.join('');
    const routes = Object.fromEntries(
      ['a', 'b', 'c', 'd']
        .filter((id) => letters.includes(id))
        .map((id) => [id, id.toUpperCase()]),
    );
    const simulation = simulateMap(rows, routes);

    simulation.advanceUntilArrival(200);

    expect(
      simulation.state.every(
        ({ position, target }) => target && isSameCell(position, target),
      ),
    ).toBe(true);
  });

  it('lets two robots that meet head-on pass each other', () => {
    const simulation = simulateMap(['.......', 'B.a.b.A', '.......'], {
      a: 'A',
      b: 'B',
    });

    simulation.advanceUntilArrival(100);

    expect(simulation.get('a').position).toEqual(at(6, 1));
    expect(simulation.get('b').position).toEqual(at(0, 1));
    expect(simulation.tick).toBeLessThan(15);
  });

  it('sends one robot back around when two meet in a loop', () => {
    const simulation = simulateMap(['.......', '.#####.', 'a.....b'], {
      a: 'b',
      b: 'a',
    });
    simulation.sendTo('a', at(5, 0));
    simulation.sendTo('b', at(1, 0));

    simulation.advanceUntilArrival(200);

    expect(simulation.get('a').position).toEqual(at(5, 0));
    expect(simulation.get('b').position).toEqual(at(1, 0));
  });

  it('updates the reason of a wait without restarting it', () => {
    const simulation = simulateMap(['ab..T'], { a: 'T' }, ['b']);
    simulation.advance();
    expect(simulation.get('a')).toMatchObject(waiting(1));

    simulation.setCondition('b', FAULTY);
    simulation.advance();
    expect(simulation.get('a')).toMatchObject(
      waiting(1, 'FAULTY_ROBOT_BLOCKING'),
    );
    expect(simulation.get('a').position).toEqual(at(0, 0));
  });

  it('drives around a robot that does not move', () => {
    const simulation = simulateMap(['.....', 'a.b.T', '.....'], { a: 'T' }, [
      'b',
    ]);

    simulation.advanceUntilArrival(100);

    expect(simulation.get('a').position).toEqual(at(4, 1));
    expect(simulation.get('b').position).toEqual(at(2, 1));
  });

  it('takes another way when a robot breaks down in front of it', () => {
    const simulation = simulateMap(['.....', 'ab..T', '.....'], {
      a: 'T',
      b: 'T',
    });
    simulation.setCondition('b', FAULTY);

    simulation.advanceUntilArrival(30);

    expect(simulation.get('a').position).toEqual(at(4, 1));
    expect(simulation.get('b').position).toEqual(at(1, 1));
  });

  it('keeps target and phase while waiting for hundreds of ticks', () => {
    const simulation = simulateMap(['abT'], { a: 'T' }, ['b']);
    const before = simulation.get('a');
    const alerts: unknown[] = [];

    for (let tick = 0; tick < 300; tick += 1) {
      alerts.push(...simulation.advance().map(({ alert }) => alert));
    }

    expect(simulation.get('a')).toMatchObject({
      position: before.position,
      target: before.target,
      phase: before.phase,
      ...waiting(1),
    });
    expect(alerts.filter((alert) => alert !== null)).toEqual(['STARVATION']);
  });

  it('reports a dead end that two robots cannot leave exactly once', () => {
    const simulation = simulateMap(['ab'], { a: 'b', b: 'a' });
    const alerts: unknown[] = [];

    for (let tick = 0; tick < 300; tick += 1) {
      alerts.push(
        ...simulation
          .advance()
          .filter(({ alert }) => alert !== null)
          .map(({ robot, alert }) => [robot.id, alert, simulation.tick]),
      );
    }

    expect(simulation.state.map(({ position }) => position)).toEqual([
      at(0, 0),
      at(1, 0),
    ]);
    expect(alerts).toEqual([
      ['a', 'DEADLOCK', 1 + STALLED_AFTER_TICKS],
      ['b', 'DEADLOCK', 1 + STALLED_AFTER_TICKS],
    ]);
  });

  it('starts a new wait after the robot has moved', () => {
    const simulation = simulateMap(['ab..AB'], { a: 'A', b: 'B' });
    simulation.setCondition('b', FAULTY);
    simulation.advance();
    simulation.advance();
    simulation.advance();
    expect(simulation.get('a')).toMatchObject(
      waiting(1, 'FAULTY_ROBOT_BLOCKING'),
    );

    simulation.setCondition('b', ACTIVE);
    simulation.advance();
    expect(simulation.get('a')).toMatchObject({
      ...ACTIVE,
      position: at(1, 0),
    });

    simulation.setCondition('b', FAULTY);
    simulation.advance();
    expect(simulation.get('a')).toMatchObject(
      waiting(5, 'FAULTY_ROBOT_BLOCKING'),
    );
  });
});
