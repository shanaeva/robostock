import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  EngineSimulation,
  FAULTY,
  makeRobot,
  waiting,
  type RobotOptions,
} from '../../../../test/engine-fixture.js';
import { runDeliveryTick } from './deliveries.js';
import { Grid, type Cell } from './grid.js';
import {
  getParkingDelayTicks,
  needsParking,
  planParking,
  type ParkingWorld,
} from './parking.js';
import type { EngineRobot } from './robot-state.js';
import { runTick } from './simulation-engine.js';
import { HOLD_LIMIT_TICKS } from './traffic-manager.js';

const DELAY = 60;

function readMap(rows: readonly string[]) {
  const cells = rows.flatMap((row, y) =>
    row.split('').map((symbol, x) => ({ symbol, cell: at(x, y) })),
  );
  const pick = (symbols: string) =>
    cells
      .filter(({ symbol }) => symbols.includes(symbol))
      .map(({ cell }) => cell);

  return {
    grid: new Grid(rows[0]?.length ?? 0, rows.length, pick('#+')),
    stations: pick('+'),
    find: (symbol: string): Cell => pick(symbol)[0] ?? at(0, 0),
    letters: cells
      .map(({ symbol }) => symbol)
      .filter((symbol) => /[a-z]/.test(symbol)),
  };
}

function createWorld(
  rows: readonly string[],
  robots: Readonly<Record<string, RobotOptions>> = {},
  overrides: Partial<ParkingWorld> = {},
): ParkingWorld {
  const { grid, stations, find, letters } = readMap(rows);

  return {
    tick: DELAY,
    grid,
    stations,
    parkingDelayTicks: DELAY,
    robots: letters.map((id) => makeRobot(id, find(id), robots[id])),
    ...overrides,
  };
}

const plan = (...args: Parameters<typeof createWorld>) => {
  const planned = planParking(createWorld(...args));

  return (id: string): EngineRobot =>
    planned.get(id) ?? makeRobot('', at(0, 0));
};

const returning = (target: Cell, options: RobotOptions = {}): RobotOptions => ({
  phase: 'RETURNING_TO_CHARGER',
  target,
  ...options,
});

describe('getParkingDelayTicks', () => {
  it.each([
    [500, 60],
    [50, 600],
    [5000, 6],
    [700, 43],
  ])('waits 30 seconds at %i ms per tick', (tickDurationMs, ticks) => {
    expect(getParkingDelayTicks(tickDurationMs)).toBe(ticks);
  });
});

describe('needsParking', () => {
  const isDue = (tick: number, options: RobotOptions = {}) =>
    needsParking(makeRobot('a', at(0, 0), options), tick, DELAY);

  it('is true after every full delay without a change', () => {
    const due = Array.from({ length: 200 }, (_, index) => index + 1).filter(
      (tick) => isDue(tick),
    );

    expect(due).toEqual([60, 120, 180]);
  });

  it('counts from the last change', () => {
    expect(isDue(60, { updatedTick: 5 })).toBe(false);
    expect(isDue(65, { updatedTick: 5 })).toBe(true);
  });

  it.each<[string, RobotOptions]>([
    ['is broken', { condition: FAULTY }],
    ['waits', { condition: waiting(50) }],
    ['makes way', { refuge: at(1, 0) }],
    ['is parked', { phase: 'PARKED' }],
    ['fetches cargo', { phase: 'TO_PICKUP' }],
    ['loads', { phase: 'LOADING' }],
    ['carries cargo', { phase: 'TO_DROPOFF' }],
    ['unloads', { phase: 'UNLOADING' }],
    ['is broken on its way', returning(at(1, 0), { condition: FAULTY })],
  ])('is false for a robot that %s', (_name, options) => {
    expect(isDue(60, options)).toBe(false);
  });

  it('is true on every tick of a trip', () => {
    for (const tick of [61, 62]) {
      expect(isDue(tick, returning(at(1, 0)))).toBe(true);
    }
  });
});

describe('planParking', () => {
  it('sends an idle robot to the cell next to the station', () => {
    expect(plan(['a...+'])('a')).toMatchObject({
      phase: 'RETURNING_TO_CHARGER',
      target: at(3, 0),
      nextStep: null,
      refuge: null,
    });
  });

  it.each([1, 59, 61, 119])('leaves it alone at tick %i', (tick) => {
    expect(plan(['a...+'], {}, { tick })('a')).toMatchObject({
      phase: 'IDLE',
      target: null,
    });
  });

  it('never parks without a delay in the world', () => {
    const { grid, stations, robots } = createWorld(['a...+']);
    const world = { tick: DELAY, grid, robots, ...(stations && { stations }) };

    expect(planParking(world).get('a')).toMatchObject({ phase: 'IDLE' });
  });

  it('keeps a robot that already stands next to a station', () => {
    expect(plan(['.+a.+'])('a')).toMatchObject({
      phase: 'PARKED',
      target: null,
      position: at(2, 0),
    });
  });

  it('measures the way instead of the distance', () => {
    expect(plan(['+#a...+', '..#....', '.......'])('a').target).toEqual(
      at(5, 0),
    );
  });

  it('takes the first station of two that are equally far', () => {
    const world = createWorld(['+..a..+']);
    const stations = [...(world.stations ?? [])];
    const target = (list: Cell[]) =>
      planParking({ ...world, stations: list }).get('a')?.target;

    expect(target(stations)).toEqual(at(1, 0));
    expect(target(stations.reverse())).toEqual(at(5, 0));
  });

  it.each([
    [['a.#..', '.....', '#.+..', '.....'], at(2, 1)],
    [['....a', '.....', '..+.#', '.....'], at(2, 1)],
    [['.....', '.#...', '..+..', '....a'], at(3, 2)],
    [['.....', '.....', '..+..', '.a...'], at(2, 3)],
  ])('prefers north, east, south and west: %o', (rows, target) => {
    expect(plan(rows)('a').target).toEqual(target);
  });

  it('finds no place next to a station in a closed corner', () => {
    expect(plan(['+#.a.', '#....'])('a')).toMatchObject({
      phase: 'IDLE',
      target: null,
    });
  });

  it.each([
    ['there is no station', ['a....']],
    ['a wall is in the way', ['a.#.+']],
  ])('stays where it is when %s', (_name, rows) => {
    expect(plan(rows)('a')).toMatchObject({
      phase: 'IDLE',
      mode: 'ACTIVE',
      target: null,
      position: at(0, 0),
    });
  });

  it.each<[string, RobotOptions]>([
    ['is broken', { condition: FAULTY, phase: 'TO_PICKUP' }],
    ['is parked', { phase: 'PARKED' }],
    ['is idle', { updatedTick: 1 }],
  ])('does not count on a way through a robot that %s', (_name, options) => {
    expect(plan(['ab..+'], { b: options })('a').phase).toBe('IDLE');
  });

  it.each<[string, RobotOptions]>([
    ['loads', { phase: 'LOADING' }],
    ['drives', { phase: 'TO_PICKUP', target: at(2, 0) }],
    ['is about to park as well', {}],
  ])('counts on a way through a robot that %s', (_name, options) => {
    expect(plan(['ab...+'], { b: options })('a')).toMatchObject({
      phase: 'RETURNING_TO_CHARGER',
      target: at(4, 0),
    });
  });

  it('sees a robot that parks on the spot as an obstacle', () => {
    const planned = plan(['b.a+', '###.']);

    expect(planned('a')).toMatchObject({ phase: 'PARKED' });
    expect(planned('b')).toMatchObject({ phase: 'IDLE' });
  });

  it('avoids cells that deliveries need', () => {
    expect(
      plan(['a....', '..+..', '.....'], {}, { reservedCells: [at(2, 0)] })('a')
        .target,
    ).toEqual(at(1, 1));
  });

  it.each<[string, RobotOptions]>([
    ['parked', { phase: 'PARKED' }],
    ['idle', { updatedTick: 1 }],
    ['moving', { phase: 'TO_PICKUP', target: at(0, 0) }],
    ['broken', { condition: FAULTY }],
  ])('avoids the cell of a robot that is %s', (_name, options) => {
    expect(
      plan(['a.b..', '..+..', '.....'], { b: options })('a').target,
    ).toEqual(at(1, 1));
  });

  it.each([waiting(59), FAULTY])(
    'avoids the cell that another robot is on its way to (%o)',
    (condition) => {
      expect(
        plan(['a....', '..+..', '....b'], {
          b: returning(at(2, 0), { condition }),
        })('a').target,
      ).toEqual(at(1, 1));
    },
  );

  it('never gives one cell to two robots', () => {
    const planned = plan(['a.b', '#.#', '#+#']);

    expect(planned('a')).toMatchObject({
      phase: 'RETURNING_TO_CHARGER',
      target: at(1, 1),
    });
    expect(planned('b')).toMatchObject({ phase: 'IDLE', target: null });
  });

  it('decides by id and not by the order of the robots', () => {
    const world = createWorld(['a.b', '#.#', '#+#']);
    const planned = planParking({
      ...world,
      robots: [...world.robots].reverse(),
    });

    expect(planned.get('a')?.target).toEqual(at(1, 1));
    expect([...planned.keys()]).toEqual(['b', 'a']);
  });

  it('does not change the robots it is given', () => {
    const world = createWorld(['a...+']);
    const before = structuredClone(world.robots);

    planParking(world);

    expect(world.robots).toEqual(before);
  });

  describe('for a robot on its way', () => {
    const rows = ['a....', '..+..', '....b'];
    const target = at(2, 0);

    it.each<[string, Partial<ParkingWorld>, RobotOptions]>([
      ['nothing happens', {}, {}],
      ['it has just begun to wait', {}, { condition: waiting(DELAY - 1) }],
      [
        'it has waited a little',
        {},
        { condition: waiting(DELAY - HOLD_LIMIT_TICKS + 1) },
      ],
      ['another cell is needed', { reservedCells: [at(1, 1)] }, {}],
      ['it is broken', { reservedCells: [target] }, { condition: FAULTY }],
    ])('changes nothing while %s', (_name, overrides, options) => {
      const world = createWorld(
        rows,
        { a: returning(target, options) },
        overrides,
      );

      expect(planParking(world).get('a')).toBe(world.robots[0]);
    });

    it('gives up after waiting too long', () => {
      expect(
        plan(rows, {
          a: returning(target, {
            condition: waiting(DELAY - HOLD_LIMIT_TICKS),
            nextStep: at(1, 0),
            refuge: at(0, 1),
          }),
        })('a'),
      ).toEqual(makeRobot('a', at(0, 0)));
    });

    it('looks for another cell when a delivery needs its own', () => {
      expect(
        plan(
          rows,
          {
            a: returning(target, {
              nextStep: at(1, 0),
              refuge: at(0, 1),
              condition: waiting(DELAY - 1),
            }),
          },
          { reservedCells: [target] },
        )('a'),
      ).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
        target: at(1, 1),
        nextStep: null,
        refuge: null,
        mode: 'WAITING',
      });
    });

    it.each<[string, RobotOptions, Cell]>([
      ['parked', { phase: 'PARKED' }, at(1, 1)],
      ['idle', { updatedTick: 1 }, at(1, 1)],
      [
        'broken',
        { phase: 'TO_PICKUP', target: at(4, 2), condition: FAULTY },
        at(1, 1),
      ],
      ['loading', { phase: 'LOADING', target }, at(1, 1)],
      ['driving on', { phase: 'TO_PICKUP', target: at(4, 2) }, target],
    ])('reacts to a robot on its cell that is %s', (_name, options, cell) => {
      expect(
        plan(['a.b..', '..+..', '.....'], {
          a: returning(target),
          b: options,
        })('a').target,
      ).toEqual(cell);
    });

    it('becomes idle when there is no other cell', () => {
      expect(
        plan(
          ['a..+'],
          { a: returning(at(2, 0)) },
          { reservedCells: [at(2, 0)] },
        )('a'),
      ).toMatchObject({ phase: 'IDLE', target: null });
    });

    it('finds a cell when it has lost its target', () => {
      expect(
        plan(['a..+'], { a: { phase: 'RETURNING_TO_CHARGER' } })('a').target,
      ).toEqual(at(2, 0));
    });
  });
});

describe('a returning robot in traffic', () => {
  const task = { id: 't', pickup: at(0, 1), dropoff: at(9, 9) };

  it('lets a delivery pass first, however long it has waited', () => {
    const robots = [
      makeRobot('a', at(0, 1), {
        ...returning(at(2, 1)),
        nextStep: at(1, 1),
        condition: waiting(0),
      }),
      makeRobot('b', at(1, 0), {
        phase: 'TO_PICKUP',
        target: at(1, 2),
        nextStep: at(1, 1),
        task,
        assignedTick: 5,
      }),
    ];

    expect(runTick({ tick: 10, grid: new Grid(3, 3), robots })).toMatchObject([
      { position: at(0, 1), waitReason: 'LOWER_PRIORITY' },
      { position: at(1, 1) },
    ]);
  });

  it.each([
    ['RETURNING_TO_CHARGER', null],
    ['TO_PICKUP', at(1, 0)],
  ] as const)('in %s sends a robot in its way to %o', (phase, refuge) => {
    const { grid, find } = readMap(['#.###', 'ab...']);
    const robots = [
      makeRobot('a', find('a'), {
        phase,
        target: at(4, 1),
        nextStep: at(1, 1),
        condition: waiting(7),
      }),
      makeRobot('b', find('b'), { phase: 'PARKED' }),
    ];

    expect(
      runTick({ tick: 10, grid, robots }).find(({ robot }) => robot.id === 'b')
        ?.robot.refuge ?? null,
    ).toEqual(refuge);
  });

  it.each([
    [at(5, 0), at(1, 0)],
    [at(1, 0), at(1, 2)],
  ])(
    'on its way to %o leaves another robot the refuge %o',
    (target, refuge) => {
      const { grid, find } = readMap(['#.###.#', 'ab...c.', '#.#####']);
      const robots = [
        makeRobot('a', find('a'), {
          phase: 'TO_PICKUP',
          target: at(4, 1),
          nextStep: at(1, 1),
          condition: waiting(7),
        }),
        makeRobot('b', find('b')),
        makeRobot('c', find('c'), returning(target)),
      ];

      expect(
        runDeliveryTick({
          tick: 10,
          grid,
          robots,
          queuedTasks: [],
        }).outcomes.find(({ robot }) => robot.id === 'b')?.robot.refuge,
      ).toEqual(refuge);
    },
  );
});

describe('parking in a simulation', () => {
  const start = (
    rows: readonly string[],
    robots: Readonly<Record<string, RobotOptions>> = {},
    parkingDelayTicks = 5,
  ) => {
    const { grid, stations, find, letters } = readMap(rows);

    return new EngineSimulation(
      grid,
      letters.map((id) => makeRobot(id, find(id), robots[id])),
      { stations, parkingDelayTicks },
    );
  };
  const run = (simulation: EngineSimulation, ticks: number) => {
    for (let count = 0; count < ticks; count += 1) {
      simulation.advanceDeliveries();
    }
  };
  const history = (simulation: EngineSimulation, ticks: number, id = 'a') =>
    Array.from({ length: ticks }, () => {
      simulation.advanceDeliveries();
      const { phase, position } = simulation.get(id);

      return `${phase} ${String(position.x)}`;
    });

  it('goes from waiting to parking', () => {
    expect(history(start(['a...+']), 10)).toEqual([
      ...Array<string>(4).fill('IDLE 0'),
      'RETURNING_TO_CHARGER 1',
      'RETURNING_TO_CHARGER 2',
      ...Array<string>(4).fill('PARKED 3'),
    ]);
  });

  it('parks on the spot next to a station', () => {
    expect(history(start(['a+']), 6)).toEqual([
      ...Array<string>(4).fill('IDLE 0'),
      'PARKED 0',
      'PARKED 0',
    ]);
  });

  it('waits again after a delivery', () => {
    const simulation = start(['+..a..']);
    simulation.addTask({ id: 't', pickup: at(4, 0), dropoff: at(5, 0) });

    expect(history(simulation, 13)).toEqual([
      'LOADING 4',
      'TO_DROPOFF 4',
      'UNLOADING 5',
      ...Array<string>(5).fill('IDLE 5'),
      'RETURNING_TO_CHARGER 4',
      'RETURNING_TO_CHARGER 3',
      'RETURNING_TO_CHARGER 2',
      'PARKED 1',
      'PARKED 1',
    ]);
  });

  it('reports every change of the phase', () => {
    const simulation = start(['a...+']);
    const changes = Array.from({ length: 12 }, () =>
      simulation
        .advanceDeliveries()
        .phaseChanges.map(({ robot, phase, target, task }) => [
          simulation.tick,
          robot.phase,
          phase,
          target,
          task,
        ]),
    ).flat();

    expect(changes).toEqual([
      [5, 'IDLE', 'RETURNING_TO_CHARGER', at(3, 0), null],
      [7, 'RETURNING_TO_CHARGER', 'PARKED', null, null],
    ]);
  });

  it.each([
    [6, 'RETURNING_TO_CHARGER 2', 1],
    [9, 'PARKED 3', 2],
  ])('interrupts it for a task after tick %i', (tick, before, x) => {
    const simulation = start(['a...+.', '......']);
    expect(history(simulation, tick).at(-1)).toBe(before);
    simulation.addTask({ id: 't', pickup: at(0, 0), dropoff: at(0, 1) });

    const { assignments, abandonedTrips } = simulation.advanceDeliveries();

    expect(assignments).toMatchObject([{ robot: { id: 'a' } }]);
    expect(abandonedTrips).toEqual([]);
    expect(simulation.get('a')).toMatchObject({
      phase: 'TO_PICKUP',
      target: at(0, 0),
      position: at(x, 0),
    });
    run(simulation, 8);
    expect(simulation.get('a')).toMatchObject({ phase: 'IDLE', task: null });
  });

  it('gives the task to a parked robot that is nearer', () => {
    const simulation = start(['b.......a+'], { b: { updatedTick: 2 } }, 100);
    run(simulation, 100);
    expect(simulation.get('a').phase).toBe('PARKED');
    simulation.addTask({ id: 't', pickup: at(7, 0), dropoff: at(5, 0) });

    expect(simulation.advanceDeliveries().assignments).toMatchObject([
      { robot: { id: 'a' } },
    ]);
  });

  it('makes way for a delivery and does not return to the needed cell', () => {
    const simulation = start(['b...a+', '####.#']);
    run(simulation, 5);
    expect(simulation.get('a')).toMatchObject({ phase: 'PARKED' });
    simulation.addTask({ id: 't', pickup: at(1, 0), dropoff: at(4, 0) });
    const phases = new Set<string>();

    while (simulation.get('b').phase !== 'UNLOADING' && simulation.tick < 60) {
      simulation.advanceDeliveries();
      phases.add(simulation.get('a').phase);
    }

    expect(simulation.get('b')).toMatchObject({
      phase: 'UNLOADING',
      position: at(4, 0),
    });
    expect(simulation.get('a')).toMatchObject({ position: at(4, 1) });
    expect([...phases]).toEqual(['PARKED', 'IDLE']);
  });

  it('waits the whole delay again after it has made way', () => {
    const simulation = start(['+a..', '##.#'], {
      a: { phase: 'PARKED', refuge: at(2, 0), nextStep: at(2, 0) },
    });

    expect(history(simulation, 7)).toEqual([
      ...Array<string>(5).fill('IDLE 2'),
      'PARKED 1',
      'PARKED 1',
    ]);
  });

  it('gives up in front of a blocked way and tries again, without alerts', () => {
    const simulation = start(['a..b.+'], { b: { phase: 'LOADING' } });
    const alerts = new Set<string | null>();
    const phases: string[] = [];

    for (let count = 0; count < 60; count += 1) {
      for (const { alert } of simulation.advanceDeliveries().outcomes) {
        alerts.add(alert);
      }
      const { phase } = simulation.get('a');

      if (phase !== phases.at(-1)) {
        phases.push(phase);
      }
    }

    expect([...alerts]).toEqual([null]);
    expect(phases.slice(0, 4)).toEqual([
      'IDLE',
      'RETURNING_TO_CHARGER',
      'IDLE',
      'RETURNING_TO_CHARGER',
    ]);
    expect(simulation.get('a').position).toEqual(at(2, 0));
  });

  it('fills the cells of two stations without sharing any', () => {
    const simulation = start(
      ['a.b.c', '.....', '.+.+.', '.....', 'd.e.f'],
      {},
      3,
    );

    for (let tick = 0; tick < 60; tick += 1) {
      simulation.advanceDeliveries();
      const cells = simulation.state.map(
        ({ position: { x, y } }) => `${String(x)}:${String(y)}`,
      );
      expect(new Set(cells).size).toBe(6);
      expect(cells).not.toContain('1:2');
      expect(cells).not.toContain('3:2');
    }
    expect(simulation.state.map(({ phase }) => phase)).toEqual(
      Array<string>(6).fill('PARKED'),
    );
  });

  it('resumes its trip after a breakdown', () => {
    const simulation = start(['a....+']);
    run(simulation, 6);
    simulation.setCondition('a', FAULTY);
    run(simulation, 30);
    expect(simulation.get('a')).toMatchObject({
      phase: 'RETURNING_TO_CHARGER',
      position: at(2, 0),
      mode: 'FAULTY',
    });

    simulation.setCondition('a', ACTIVE);
    run(simulation, 2);

    expect(simulation.get('a')).toMatchObject({
      phase: 'PARKED',
      position: at(4, 0),
    });
  });
});
