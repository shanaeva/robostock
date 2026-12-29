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
} from '../../../../test/engine-fixture.js';
import { assignTasks, getSlowDeliveryTicks } from './deliveries.js';
import { Grid, type Cell } from './grid.js';
import type { DeliveryTask, EngineRobot } from './robot-state.js';

const makeTask = (id: string, pickup: Cell, dropoff: Cell): DeliveryTask => ({
  id,
  pickup,
  dropoff,
});

describe('assignTasks', () => {
  const grid = new Grid(10, 10);
  const task = makeTask('t', at(5, 5), at(9, 9));

  const assign = (
    robots: readonly EngineRobot[],
    queuedTasks: readonly DeliveryTask[] = [task],
    map = grid,
  ) =>
    assignTasks({ tick: 1, grid: map, robots, queuedTasks }).map(
      (assignment) => [assignment.robot.id, assignment.task.id],
    );

  it('gives the task to the nearest robot', () => {
    expect(
      assign([makeRobot('a', at(0, 0)), makeRobot('b', at(5, 8))]),
    ).toEqual([['b', 't']]);
  });

  it('measures the real way, not the straight line', () => {
    const { grid: map, find } = parseMap('....', 'aP#.', '.###', '...b');
    const robots = [makeRobot('a', find('a')), makeRobot('b', find('b'))];
    const behindTheWall = makeTask('t', at(3, 1), at(0, 0));

    expect(assign(robots, [behindTheWall], map)).toEqual([['a', 't']]);
  });

  it('prefers the lower id among equally near robots in any order', () => {
    const robots = [makeRobot('b', at(5, 4)), makeRobot('a', at(5, 6))];

    expect(assign(robots)).toEqual([['a', 't']]);
    expect(assign(robots.toReversed())).toEqual([['a', 't']]);
  });

  it('takes a robot that already stands on the pickup', () => {
    expect(
      assign([makeRobot('a', at(5, 4)), makeRobot('b', at(5, 5))]),
    ).toEqual([['b', 't']]);
  });

  it('serves the oldest tasks first while there are robots', () => {
    const tasks = [
      makeTask('first', at(9, 0), at(0, 9)),
      makeTask('second', at(0, 1), at(0, 9)),
      makeTask('third', at(0, 0), at(0, 9)),
    ];

    expect(
      assign([makeRobot('a', at(0, 0)), makeRobot('b', at(1, 0))], tasks),
    ).toEqual([
      ['b', 'first'],
      ['a', 'second'],
    ]);
  });

  it.each<[string, EngineRobot]>([
    ['faulty', makeRobot('a', at(0, 0), { condition: FAULTY })],
    ['on a delivery', makeTraveller('a', at(0, 0), at(1, 1), { task })],
    ['loading', makeRobot('a', at(0, 0), { phase: 'LOADING' })],
    ['keeping a task', makeRobot('a', at(0, 0), { task })],
  ])('skips a robot that is %s', (_name, robot) => {
    expect(assign([robot])).toEqual([]);
  });

  it('takes an idle robot that is stepping aside', () => {
    const robot = makeRobot('a', at(0, 0), {
      refuge: at(3, 3),
      condition: waiting(1),
    });

    expect(assign([robot])).toEqual([['a', 't']]);
  });

  it.each<[string, string[], DeliveryTask]>([
    ['the pickup is cut off', ['a.#..'], makeTask('t', at(3, 0), at(4, 0))],
    ['the dropoff is cut off', ['a.#..'], makeTask('t', at(1, 0), at(4, 0))],
    ['the pickup is blocked', ['a.#..'], makeTask('t', at(2, 0), at(1, 0))],
    ['the dropoff is blocked', ['a.#..'], makeTask('t', at(1, 0), at(2, 0))],
    ['the pickup is outside', ['a.#..'], makeTask('t', at(0, 1), at(1, 0))],
    ['the dropoff is outside', ['a.#..'], makeTask('t', at(1, 0), at(9, 0))],
  ])('leaves a task queued when %s', (_name, rows, lost) => {
    const { grid: map, find } = parseMap(...rows);
    const robot = makeRobot('a', find('a'));

    expect(assign([robot], [lost], map)).toEqual([]);
    expect(
      assign([robot], [lost, makeTask('ok', at(1, 0), at(0, 0))], map),
    ).toEqual([['a', 'ok']]);
  });

  it.each([
    ['pickup', makeTask('lost', at(9, 0), at(1, 0))],
    ['dropoff', makeTask('lost', at(1, 0), at(9, 0))],
  ])('never mistakes a %s outside the map for another cell', (_, lost) => {
    const map = new Grid(5, 2);
    const robots = [makeRobot('a', at(0, 0)), makeRobot('b', at(0, 1))];
    const valid = makeTask('valid', at(4, 1), at(0, 0));

    expect(assign(robots, [valid, lost], map)).toEqual([['b', 'valid']]);
  });

  it('skips a faulty robot on the pickup itself', () => {
    const robot = makeRobot('a', task.pickup, { condition: FAULTY });

    expect(assign([robot])).toEqual([]);
  });

  it('does not plan through a faulty robot', () => {
    const robots = [
      makeRobot('a', at(0, 0)),
      makeRobot('f', at(1, 0), { condition: FAULTY }),
    ];

    expect(
      assign(robots, [makeTask('t', at(2, 0), at(3, 0))], new Grid(4, 1)),
    ).toEqual([]);
  });

  it('does nothing without tasks or robots', () => {
    expect(assign([makeRobot('a', at(0, 0))], [])).toEqual([]);
    expect(assign([])).toEqual([]);
  });
});

describe('a delivery', () => {
  const start = (robot = makeRobot('a', at(0, 0))) => {
    const simulation = new EngineSimulation(new Grid(6, 1), [robot]);
    simulation.addTask(makeTask('t', at(2, 0), at(4, 0)));

    return simulation;
  };
  const describeRobot = (simulation: EngineSimulation) => {
    const { position, phase, target, task } = simulation.get('a');

    return [position.x, phase, target?.x ?? null, task?.id ?? null];
  };

  it('takes one tick for loading and one for unloading', () => {
    const simulation = start();
    const history = Array.from({ length: 8 }, () => {
      simulation.advance();

      return describeRobot(simulation);
    });

    expect(history).toEqual([
      [1, 'TO_PICKUP', 2, 't'],
      [2, 'LOADING', 2, 't'],
      [2, 'TO_DROPOFF', 4, 't'],
      [3, 'TO_DROPOFF', 4, 't'],
      [4, 'UNLOADING', 4, 't'],
      [4, 'IDLE', null, null],
      [4, 'IDLE', null, null],
      [4, 'IDLE', null, null],
    ]);
  });

  it('reports every phase change once', () => {
    const simulation = start();
    const changes = Array.from({ length: 10 }, () =>
      simulation
        .advanceDeliveries()
        .phaseChanges.map(({ robot, phase, position, task }) => [
          simulation.tick,
          robot.phase,
          phase,
          position.x,
          task?.id,
        ]),
    ).flat();

    expect(changes).toEqual([
      [2, 'TO_PICKUP', 'LOADING', 2, 't'],
      [3, 'LOADING', 'TO_DROPOFF', 2, 't'],
      [5, 'TO_DROPOFF', 'UNLOADING', 4, 't'],
      [6, 'UNLOADING', 'IDLE', 4, 't'],
    ]);
  });

  it('starts loading at once when the robot is already there', () => {
    const simulation = start(makeRobot('a', at(2, 0)));

    simulation.advance();

    expect(describeRobot(simulation)).toEqual([2, 'LOADING', 2, 't']);
  });

  it('resets whatever the idle robot was doing', () => {
    const simulation = start(
      makeRobot('a', at(0, 0), { refuge: at(5, 0), condition: waiting(-3) }),
    );
    const { assignments } = simulation.advanceDeliveries();

    expect(assignments).toHaveLength(1);
    expect(simulation.get('a')).toMatchObject({
      ...ACTIVE,
      refuge: null,
      assignedTick: 1,
      position: at(1, 0),
    });
  });

  it('turns an idle robot around that was stepping aside', () => {
    const simulation = new EngineSimulation(new Grid(6, 1), [
      makeRobot('a', at(2, 0), { refuge: at(0, 0), nextStep: at(1, 0) }),
    ]);
    simulation.addTask(makeTask('t', at(4, 0), at(5, 0)));

    simulation.advance();

    expect(simulation.get('a').position).toEqual(at(3, 0));
  });

  it('follows one another as soon as the robot is free', () => {
    const simulation = start();
    simulation.addTask(makeTask('next', at(5, 0), at(0, 0)));

    for (let tick = 0; tick < 7; tick += 1) {
      simulation.advance();
    }

    expect(describeRobot(simulation)).toEqual([5, 'LOADING', 5, 'next']);
  });

  it.each([1, 2, 3, 4, 5])('stands still while faulty from tick %i', (tick) => {
    const simulation = start();

    for (let count = 0; count < tick; count += 1) {
      simulation.advance();
    }
    const before = describeRobot(simulation);
    simulation.setCondition('a', FAULTY);

    for (let count = 0; count < 20; count += 1) {
      simulation.advance();
    }

    expect(describeRobot(simulation)).toEqual(before);
    simulation.setCondition('a', ACTIVE);

    for (let count = 0; count < 10; count += 1) {
      simulation.advance();
    }
    expect(describeRobot(simulation)).toEqual([4, 'IDLE', null, null]);
  });

  it.each([
    [new Grid(6, 1), 200],
    [new Grid(20, 20), 400],
    [new Grid(500, 500), 10_000],
  ])('is slow after a time that depends on the map', (grid, ticks) => {
    expect(getSlowDeliveryTicks(grid)).toBe(ticks);
  });

  it('is reported once when it is slow', () => {
    const grid = new Grid(2, 1);
    const task = makeTask('t', at(1, 0), at(0, 0));
    const simulation = new EngineSimulation(grid, [
      makeTraveller('a', at(0, 0), at(1, 0), { task, assignedTick: 0 }),
      makeRobot('b', at(1, 0)),
    ]);
    const reports = Array.from({ length: 500 }, () =>
      simulation
        .advanceDeliveries()
        .slowRobots.map(({ id }) => [id, simulation.tick]),
    ).flat();

    expect(reports).toEqual([['a', getSlowDeliveryTicks(grid)]]);
  });
});

describe('deliveries under pressure', () => {
  interface Dock {
    rows: readonly string[];
    robots: readonly string[];
    pickup: string;
    dropoff: string;
  }

  function deliver({ rows, robots, pickup, dropoff }: Dock, ticks: number) {
    const { grid, find } = parseMap(...rows);
    const simulation = new EngineSimulation(
      grid,
      robots.map((id) => makeRobot(id, find(id))),
    );
    const completed = new Map(robots.map((id) => [id, 0]));
    const startedAt = new Map<string, number>();
    let slowest = 0;
    let queued = 0;
    let created = 0;

    for (let tick = 1; tick <= ticks; tick += 1) {
      while (queued < robots.length) {
        created += 1;
        queued += 1;
        simulation.addTask(
          makeTask(String(created), find(pickup), find(dropoff)),
        );
      }
      const before = new Map(
        simulation.state.map((robot) => [robot.id, robot]),
      );
      const { assignments, phaseChanges } = simulation.advanceDeliveries();
      const changed = new Set(phaseChanges.map(({ robot }) => robot.id));
      const assigned = new Set(assignments.map(({ robot }) => robot.id));

      for (const robot of simulation.state) {
        const old = before.get(robot.id);

        if (!changed.has(robot.id) && !assigned.has(robot.id)) {
          expect(robot.task).toBe(old?.task);
          expect(robot.target).toBe(old?.target);
          expect(robot.phase).toBe(old?.phase);
        }
      }

      for (const id of assigned) {
        queued -= 1;
        startedAt.set(id, tick);
      }

      for (const { robot, phase } of phaseChanges) {
        if (phase === 'IDLE') {
          completed.set(robot.id, (completed.get(robot.id) ?? 0) + 1);
          slowest = Math.max(slowest, tick - (startedAt.get(robot.id) ?? 0));
        }
      }
    }
    const pending = simulation.state
      .filter(({ task }) => task)
      .map(({ id }) => ticks - (startedAt.get(id) ?? 0));

    return {
      slowest: Math.max(slowest, ...pending),
      counts: [...completed.values()],
    };
  }

  it.each<[string, Dock]>([
    [
      'a dead-end pickup',
      {
        rows: ['#P#####', '#.#####', 'abc...D', '.......'],
        robots: ['a', 'b', 'c'],
        pickup: 'P',
        dropoff: 'D',
      },
    ],
    [
      'a dead-end dropoff',
      {
        rows: ['P......', 'abc....', '#####.#', '#####D#'],
        robots: ['a', 'b', 'c'],
        pickup: 'P',
        dropoff: 'D',
      },
    ],
    [
      'dead ends on both sides',
      {
        rows: ['#P#...#', '#.#.#.#', 'abc.d..', '#####.#', '#####D#'],
        robots: ['a', 'b', 'c', 'd'],
        pickup: 'P',
        dropoff: 'D',
      },
    ],
    [
      'pickup and dropoff side by side',
      {
        rows: ['.....', '.PD..', 'abcde'],
        robots: ['a', 'b', 'c', 'd', 'e'],
        pickup: 'P',
        dropoff: 'D',
      },
    ],
    [
      'pickup and dropoff side by side in a corner',
      {
        rows: ['##D#', '##P.', 'abc.', '....'],
        robots: ['a', 'b', 'c'],
        pickup: 'P',
        dropoff: 'D',
      },
    ],
    [
      'one lane with a single passing place',
      {
        rows: ['###.###', 'Pa...bD'],
        robots: ['a', 'b'],
        pickup: 'P',
        dropoff: 'D',
      },
    ],
  ])('let every robot deliver at %s', (_name, dock) => {
    const { slowest, counts } = deliver(dock, 3000);

    expect(Math.min(...counts)).toBeGreaterThan(20);
    expect(slowest).toBeLessThan(400);
  });

  it('repeat exactly', () => {
    const dock: Dock = {
      rows: ['#P#...#', '#.#.#.#', 'abc.d..', '#####.#', '#####D#'],
      robots: ['a', 'b', 'c', 'd'],
      pickup: 'P',
      dropoff: 'D',
    };

    expect(deliver(dock, 500)).toEqual(deliver(dock, 500));
  });
});
