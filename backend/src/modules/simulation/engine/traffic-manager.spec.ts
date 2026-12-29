import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  FAULTY,
  makeRobot,
  makeTraveller,
  parseMap,
  waiting,
} from '../../../../test/engine-fixture.js';
import { Grid } from './grid.js';
import type { EngineRobot } from './robot-state.js';
import { planTraffic, REROUTE_INTERVAL_TICKS } from './traffic-manager.js';

const grid = new Grid(5, 5);
const START = 10;
const RETRY = START + REROUTE_INTERVAL_TICKS;

const plan = (robots: readonly EngineRobot[], tick = RETRY, map = grid) =>
  planTraffic({ tick, grid: map, robots });

const summarizeSteps = (result: ReturnType<typeof plan>) =>
  result.steps.map(({ robot, to }) => [robot.id, to]);

const summarizeRefusals = (result: ReturnType<typeof plan>) =>
  result.refused.map(({ robot, reason }) => [robot.id, reason]);

describe('planTraffic', () => {
  describe('without a route', () => {
    it('plans a shortest route and proposes its first step', () => {
      const result = plan([makeTraveller('a', at(0, 0), at(2, 0))]);

      expect(summarizeSteps(result)).toEqual([['a', at(1, 0)]]);
      expect([...result.newPaths]).toEqual([['a', [at(1, 0), at(2, 0)]]]);
      expect(result.refused).toEqual([]);
    });

    it('goes around a faulty robot', () => {
      const result = plan([
        makeTraveller('a', at(0, 1), at(2, 1)),
        makeRobot('b', at(1, 1), { condition: FAULTY }),
      ]);

      expect(result.newPaths.get('a')).toEqual([
        at(0, 0),
        at(1, 0),
        at(2, 0),
        at(2, 1),
      ]);
    });

    it('plans through the cell of a working robot', () => {
      const result = plan([
        makeTraveller('a', at(0, 1), at(2, 1)),
        makeRobot('b', at(1, 1)),
      ]);

      expect(result.newPaths.get('a')).toEqual([at(1, 1), at(2, 1)]);
    });

    it.each([
      ['a wall', '#', [], 'NO_PATH'],
      [
        'a faulty robot',
        '.',
        [makeRobot('f', at(1, 0), { condition: FAULTY })],
        'FAULTY_ROBOT_BLOCKING',
      ],
    ] as const)('refuses when %s closes the only way', (...scenario) => {
      const [, cell, others, reason] = scenario;
      const map = parseMap(`.${cell}.`).grid;
      const robot = makeTraveller('a', at(0, 0), at(2, 0));
      const result = plan([robot, ...others], RETRY, map);

      expect(summarizeRefusals(result)).toEqual([['a', reason]]);
      expect(result.steps).toEqual([]);
      expect(result.newPaths.size).toBe(0);
    });

    it('does not call a target unreachable while a working robot stands on it', () => {
      const result = plan([
        makeTraveller('a', at(0, 0), at(2, 0)),
        makeRobot('b', at(2, 0)),
      ]);

      expect(result.refused).toEqual([]);
      expect(result.newPaths.get('a')).toEqual([at(1, 0), at(2, 0)]);
    });

    it.each([
      [START + 1, 'CELL_OCCUPIED'],
      [START + 2, 'CELL_OCCUPIED'],
      [START + 3, 'NO_PATH'],
      [START + 4, 'CELL_OCCUPIED'],
      [START + 6, 'NO_PATH'],
    ])('looks for a way again only now and then (tick %i)', (tick, reason) => {
      const robot = makeTraveller('a', at(0, 0), at(2, 0), {
        condition: waiting(START),
      });

      expect(
        summarizeRefusals(plan([robot], tick, parseMap('.#.').grid)),
      ).toEqual([['a', reason]]);
    });

    it('sets off once the way is open again', () => {
      const robot = makeTraveller('a', at(0, 0), at(2, 0), {
        condition: waiting(START, 'FAULTY_ROBOT_BLOCKING'),
      });
      const recovered = makeRobot('b', at(1, 0));
      const map = new Grid(3, 1);

      expect(plan([robot, recovered], RETRY - 1, map).steps).toEqual([]);
      expect(summarizeSteps(plan([robot, recovered], RETRY, map))).toEqual([
        ['a', at(1, 0)],
      ]);
    });
  });

  describe('with a route', () => {
    it('keeps following it', () => {
      const robot = makeTraveller('a', at(0, 0), at(2, 0), {
        nextStep: at(0, 1),
      });
      const result = plan([robot]);

      expect(summarizeSteps(result)).toEqual([['a', at(0, 1)]]);
      expect(result.newPaths.size).toBe(0);
    });

    it('keeps following it towards a robot that is in the way', () => {
      const robot = makeTraveller('a', at(0, 0), at(2, 0), {
        nextStep: at(1, 0),
      });

      expect(plan([robot, makeRobot('b', at(1, 0))]).newPaths.size).toBe(0);
    });

    it.each([
      [1, false],
      [2, false],
      [3, true],
      [4, false],
      [5, false],
      [6, true],
      [9, true],
    ])('looks for a detour after %i ticks of waiting: %s', (ticks, isDue) => {
      const robot = makeTraveller('a', at(0, 0), at(2, 0), {
        nextStep: at(1, 0),
        condition: waiting(START),
      });
      const result = plan([robot, makeRobot('b', at(1, 0))], START + ticks);

      expect(result.newPaths.has('a')).toBe(isDue);
      expect(summarizeSteps(result)).toEqual([
        ['a', isDue ? at(0, 1) : at(1, 0)],
      ]);
    });

    it('looks for a detour even when a robot elsewhere has found one', () => {
      const result = plan(
        [0, 3].flatMap((y) => [
          makeTraveller(`a${String(y)}`, at(0, y), at(2, y), {
            nextStep: at(1, y),
            condition: waiting(START),
          }),
          makeRobot(`b${String(y)}`, at(1, y)),
        ]),
      );

      expect([...result.newPaths.keys()].sort()).toEqual(['a0', 'a3']);
    });

    it('avoids every other robot on a detour', () => {
      const robot = makeTraveller('a', at(0, 1), at(3, 1), {
        nextStep: at(1, 1),
        condition: waiting(START),
      });
      const result = plan([
        robot,
        makeRobot('b', at(1, 1)),
        makeRobot('c', at(1, 0)),
        makeRobot('d', at(2, 2)),
      ]);

      expect(result.newPaths.get('a')).toEqual([
        at(0, 2),
        at(1, 2),
        at(1, 3),
        at(2, 3),
        at(3, 3),
        at(3, 2),
        at(3, 1),
      ]);
    });

    it.each([
      ['there is no detour', at(2, 0), at(1, 0)],
      ['the target itself is occupied', at(1, 0), at(1, 0)],
    ])('keeps its route while %s', (_name, target, occupied) => {
      const robot = makeTraveller('a', at(0, 0), target, {
        nextStep: at(1, 0),
        condition: waiting(START),
      });
      const result = plan(
        [robot, makeRobot('b', occupied, { phase: 'LOADING' })],
        RETRY,
        new Grid(3, 1),
      );

      expect(summarizeSteps(result)).toEqual([['a', at(1, 0)]]);
      expect(result.refused).toEqual([]);
      expect(result.newPaths.size).toBe(0);
    });
  });

  describe('of two robots in each other’s way', () => {
    const makeOpposing = (first = waiting(START), second = waiting(START)) => [
      makeTraveller('a', at(1, 1), at(4, 1), {
        nextStep: at(2, 1),
        condition: first,
      }),
      makeTraveller('b', at(2, 1), at(0, 1), {
        nextStep: at(1, 1),
        condition: second,
      }),
    ];

    it('sends only the one with the lower priority around', () => {
      const result = plan(makeOpposing());

      expect([...result.newPaths.keys()]).toEqual(['b']);
    });

    it('does not depend on the order of the robots', () => {
      const result = plan(makeOpposing().reverse());

      expect([...result.newPaths.keys()]).toEqual(['b']);
    });

    it('lets the one that has waited longer keep its way', () => {
      const result = plan(
        makeOpposing(waiting(START), waiting(START - REROUTE_INTERVAL_TICKS)),
      );

      expect([...result.newPaths.keys()]).toEqual(['a']);
    });

    it('sends the other one around when the first has no detour', () => {
      const a = makeTraveller('a', at(1, 1), at(4, 1), {
        nextStep: at(2, 1),
        condition: waiting(START),
      });
      const b = makeTraveller('b', at(2, 1), at(1, 1), {
        nextStep: at(1, 1),
        condition: waiting(START),
      });
      const result = plan([a, b]);

      expect([...result.newPaths.keys()]).toEqual(['a']);
    });
  });

  describe('priority', () => {
    const makeWaiting = (id: string, x: number, since: number | null) =>
      makeTraveller(id, at(x, 0), at(x, 4), {
        nextStep: at(x, 1),
        condition: since === null ? ACTIVE : waiting(since),
      });
    const order = (robots: readonly EngineRobot[]) =>
      plan(robots, START + 1).steps.map(({ robot }) => robot.id);

    it('goes to the robot that has waited longest', () => {
      expect(
        order([
          makeWaiting('a', 0, null),
          makeWaiting('b', 1, 9),
          makeWaiting('c', 2, 5),
        ]),
      ).toEqual(['c', 'b', 'a']);
    });

    it('goes to the lower id among equals', () => {
      expect(
        order([
          makeWaiting('d', 0, null),
          makeWaiting('b', 1, null),
          makeWaiting('c', 2, 5),
          makeWaiting('a', 3, 5),
        ]),
      ).toEqual(['a', 'c', 'b', 'd']);
    });
  });

  it('leaves robots that are not travelling alone', () => {
    const result = plan([
      makeRobot('idle', at(0, 0)),
      makeTraveller('arrived', at(1, 0), at(1, 0)),
      makeTraveller('faulty', at(2, 0), at(4, 4), { condition: FAULTY }),
      makeTraveller('loading', at(3, 0), at(4, 4), { phase: 'LOADING' }),
    ]);

    expect(result).toEqual({ steps: [], refused: [], newPaths: new Map() });
  });
});
