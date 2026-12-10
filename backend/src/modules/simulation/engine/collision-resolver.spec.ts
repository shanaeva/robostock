import { describe, expect, it } from 'vitest';
import type { RobotWaitReason } from '../../../generated/prisma/enums.js';
import {
  at,
  FAULTY,
  makeRobot,
  makeTraveller,
  type RobotOptions,
} from '../../../../test/engine-fixture.js';
import { resolveCollisions, type Step } from './collision-resolver.js';
import { Grid, isAdjacentCell, isSameCell, type Cell } from './grid.js';
import type { EngineRobot } from './robot-state.js';

type Placement = readonly [id: string, from: Cell, to: Cell | null];
type Expectation = Readonly<Record<string, RobotWaitReason | 'MOVED'>>;

const FAR_TARGET = at(99, 99);

function resolve(
  placements: readonly Placement[],
  grid = new Grid(6, 6),
  options: Readonly<Record<string, Omit<RobotOptions, 'target'>>> = {},
) {
  const robots: EngineRobot[] = [];
  const steps: Step[] = [];

  for (const [id, from, to] of placements) {
    if (to) {
      const robot = makeTraveller(id, from, FAR_TARGET, options[id]);
      robots.push(robot);
      steps.push({ robot, to });
    } else {
      robots.push(makeRobot(id, from, options[id]));
    }
  }

  return resolveCollisions(grid, robots, steps);
}

function summarize({
  granted,
  refused,
}: ReturnType<typeof resolve>): Expectation {
  return Object.fromEntries([
    ...granted.map(({ robot }) => [robot.id, 'MOVED'] as const),
    ...refused.map(({ robot, reason }) => [robot.id, reason] as const),
  ]);
}

describe('resolveCollisions', () => {
  const scenarios: [string, Placement[], Expectation][] = [
    ['allows a single step', [['a', at(1, 1), at(2, 1)]], { a: 'MOVED' }],
    [
      'allows independent steps',
      [
        ['a', at(0, 0), at(1, 0)],
        ['b', at(3, 3), at(3, 4)],
      ],
      { a: 'MOVED', b: 'MOVED' },
    ],
    [
      'lets the first of two robots into a contested cell',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(3, 1), at(2, 1)],
      ],
      { a: 'MOVED', b: 'LOWER_PRIORITY' },
    ],
    [
      'lets the first of four robots into an intersection',
      [
        ['a', at(2, 1), at(2, 2)],
        ['b', at(3, 2), at(2, 2)],
        ['c', at(2, 3), at(2, 2)],
        ['d', at(1, 2), at(2, 2)],
      ],
      {
        a: 'MOVED',
        b: 'LOWER_PRIORITY',
        c: 'LOWER_PRIORITY',
        d: 'LOWER_PRIORITY',
      },
    ],
    [
      'settles several intersections at once',
      [
        ['a', at(0, 0), at(1, 0)],
        ['b', at(2, 0), at(1, 0)],
        ['c', at(4, 4), at(4, 3)],
        ['d', at(4, 2), at(4, 3)],
      ],
      { a: 'MOVED', b: 'LOWER_PRIORITY', c: 'MOVED', d: 'LOWER_PRIORITY' },
    ],
    [
      'refuses a swap',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(1, 1)],
      ],
      { a: 'SWAP_CONFLICT', b: 'SWAP_CONFLICT' },
    ],
    [
      'refuses a swap even when a third robot contests one of the cells',
      [
        ['c', at(2, 2), at(2, 1)],
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(1, 1)],
      ],
      { a: 'SWAP_CONFLICT', b: 'SWAP_CONFLICT', c: 'CELL_OCCUPIED' },
    ],
    [
      'allows following a robot that leaves',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(3, 1)],
      ],
      { a: 'MOVED', b: 'MOVED' },
    ],
    [
      'allows a whole column to follow its leader',
      [
        ['a', at(0, 0), at(1, 0)],
        ['b', at(1, 0), at(2, 0)],
        ['c', at(2, 0), at(3, 0)],
        ['d', at(3, 0), at(4, 0)],
      ],
      { a: 'MOVED', b: 'MOVED', c: 'MOVED', d: 'MOVED' },
    ],
    [
      'refuses entering the cell of a parked robot',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), null],
      ],
      { a: 'CELL_OCCUPIED' },
    ],
    [
      'names the parked robot for everyone who wants its cell',
      [
        ['a', at(1, 1), at(2, 1)],
        ['c', at(3, 1), at(2, 1)],
        ['b', at(2, 1), null],
      ],
      { a: 'CELL_OCCUPIED', c: 'CELL_OCCUPIED' },
    ],
    [
      'refuses following a robot whose own step is refused',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(3, 1)],
        ['c', at(3, 1), null],
      ],
      { a: 'CELL_OCCUPIED', b: 'CELL_OCCUPIED' },
    ],
    [
      'cascades a refusal down a whole column in any order',
      [
        ['a', at(0, 0), at(1, 0)],
        ['b', at(1, 0), at(2, 0)],
        ['c', at(2, 0), at(3, 0)],
        ['d', at(3, 0), at(4, 0)],
        ['e', at(4, 0), null],
      ],
      {
        a: 'CELL_OCCUPIED',
        b: 'CELL_OCCUPIED',
        c: 'CELL_OCCUPIED',
        d: 'CELL_OCCUPIED',
      },
    ],
    [
      'cascades a lost priority to the robots behind',
      [
        ['a', at(3, 1), at(2, 1)],
        ['b', at(1, 1), at(2, 1)],
        ['c', at(0, 1), at(1, 1)],
        ['d', at(0, 2), at(0, 1)],
      ],
      {
        a: 'MOVED',
        b: 'LOWER_PRIORITY',
        c: 'CELL_OCCUPIED',
        d: 'CELL_OCCUPIED',
      },
    ],
    [
      'refuses a step behind a swap',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(1, 1)],
        ['c', at(0, 1), at(1, 1)],
      ],
      { a: 'SWAP_CONFLICT', b: 'SWAP_CONFLICT', c: 'CELL_OCCUPIED' },
    ],
    [
      'refuses a four-robot rotation',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(2, 2)],
        ['c', at(2, 2), at(1, 2)],
        ['d', at(1, 2), at(1, 1)],
      ],
      {
        a: 'CYCLE_REJECTED',
        b: 'CYCLE_REJECTED',
        c: 'CYCLE_REJECTED',
        d: 'CYCLE_REJECTED',
      },
    ],
    [
      'refuses three robots chasing each other, which takes a diagonal step',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(2, 2)],
        ['c', at(2, 2), at(1, 1)],
      ],
      { a: 'CELL_OCCUPIED', b: 'CELL_OCCUPIED', c: 'NO_PATH' },
    ],
    [
      'refuses a six-robot rotation',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(3, 1)],
        ['c', at(3, 1), at(3, 2)],
        ['d', at(3, 2), at(2, 2)],
        ['e', at(2, 2), at(1, 2)],
        ['f', at(1, 2), at(1, 1)],
      ],
      {
        a: 'CYCLE_REJECTED',
        b: 'CYCLE_REJECTED',
        c: 'CYCLE_REJECTED',
        d: 'CYCLE_REJECTED',
        e: 'CYCLE_REJECTED',
        f: 'CYCLE_REJECTED',
      },
    ],
    [
      'allows three robots around a corner with a free cell',
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(2, 2)],
        ['c', at(2, 2), at(1, 2)],
      ],
      { a: 'MOVED', b: 'MOVED', c: 'MOVED' },
    ],
    [
      'refuses a robot that wants into a rotation',
      [
        ['x', at(1, 0), at(1, 1)],
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), at(2, 2)],
        ['c', at(2, 2), at(1, 2)],
        ['d', at(1, 2), at(1, 1)],
      ],
      {
        x: 'CELL_OCCUPIED',
        a: 'CYCLE_REJECTED',
        b: 'CYCLE_REJECTED',
        c: 'CYCLE_REJECTED',
        d: 'CYCLE_REJECTED',
      },
    ],
    [
      'refuses a step that does not move',
      [['a', at(1, 1), at(1, 1)]],
      { a: 'NO_PATH' },
    ],
    ['refuses a diagonal step', [['a', at(1, 1), at(2, 2)]], { a: 'NO_PATH' }],
    ['refuses a jump', [['a', at(1, 1), at(3, 1)]], { a: 'NO_PATH' }],
    [
      'does not let an illegal step claim a cell',
      [
        ['a', at(0, 1), at(2, 1)],
        ['b', at(3, 1), at(2, 1)],
      ],
      { a: 'NO_PATH', b: 'MOVED' },
    ],
    [
      'keeps a robot with an illegal step in its cell',
      [
        ['a', at(1, 1), at(3, 1)],
        ['b', at(0, 1), at(1, 1)],
      ],
      { a: 'NO_PATH', b: 'CELL_OCCUPIED' },
    ],
  ];

  it.each(scenarios)('%s', (_name, placements, expected) => {
    expect(summarize(resolve(placements))).toEqual(expected);
  });

  it.each([
    ['left', at(0, 0), at(-1, 0)],
    ['up', at(0, 0), at(0, -1)],
    ['right', at(5, 5), at(6, 5)],
    ['down', at(5, 5), at(5, 6)],
  ])('refuses leaving the map %s', (_name, from, to) => {
    expect(summarize(resolve([['a', from, to]]))).toEqual({ a: 'NO_PATH' });
  });

  it('refuses entering a blocked cell', () => {
    const grid = new Grid(6, 6, [at(2, 1)]);

    expect(summarize(resolve([['a', at(1, 1), at(2, 1)]], grid))).toEqual({
      a: 'NO_PATH',
    });
  });

  it('names a faulty robot as the blocker', () => {
    const result = resolve(
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(2, 1), null],
      ],
      new Grid(6, 6),
      { b: { condition: FAULTY } },
    );

    expect(summarize(result)).toEqual({ a: 'FAULTY_ROBOT_BLOCKING' });
  });

  it.each([
    ['a faulty robot', { condition: FAULTY }],
    ['an idle robot', { phase: 'IDLE' }],
    ['a loading robot', { phase: 'LOADING' }],
    ['an unloading robot', { phase: 'UNLOADING' }],
  ] as const)('never moves %s', (_name, state) => {
    const result = resolve(
      [
        ['a', at(1, 1), at(2, 1)],
        ['b', at(0, 1), at(1, 1)],
      ],
      new Grid(6, 6),
      { a: state },
    );

    expect(result.granted).toEqual([]);
  });

  it('follows the given priority, not the id', () => {
    expect(
      summarize(
        resolve([
          ['z', at(1, 1), at(2, 1)],
          ['a', at(3, 1), at(2, 1)],
        ]),
      ),
    ).toEqual({ z: 'MOVED', a: 'LOWER_PRIORITY' });
  });

  it('does nothing without steps', () => {
    expect(resolve([['a', at(1, 1), null]])).toEqual({
      granted: [],
      refused: [],
    });
  });

  it('does not change its input', () => {
    const steps = [
      { robot: makeTraveller('a', at(1, 1), FAR_TARGET), to: at(9, 9) },
    ];
    const snapshot = structuredClone(steps);

    resolveCollisions(new Grid(6, 6), [], steps);

    expect(steps).toEqual(snapshot);
  });
});

describe('resolveCollisions in every possible situation', () => {
  function findViolation(
    grid: Grid,
    robots: readonly EngineRobot[],
    granted: readonly Step[],
  ): string | null {
    const destinations = new Map(
      granted.map(({ robot, to }) => [robot.id, to]),
    );
    const moves = robots.map(({ id, position }) => ({
      id,
      from: position,
      to: destinations.get(id) ?? position,
    }));

    for (const { id, from, to } of moves) {
      if (!isSameCell(from, to) && !isAdjacentCell(from, to)) {
        return `${id} jumped`;
      }

      if (!grid.isFree(to)) {
        return `${id} entered a blocked cell`;
      }

      for (const other of moves) {
        if (other.id !== id && isSameCell(other.to, to)) {
          return `${id} and ${other.id} share a cell`;
        }

        if (
          other.id !== id &&
          isSameCell(other.to, from) &&
          isSameCell(other.from, to)
        ) {
          return `${id} and ${other.id} swapped`;
        }
      }
    }

    for (const start of moves) {
      let current = start;

      for (let hops = 0; hops < moves.length; hops += 1) {
        const next = moves.find(
          ({ from, to }) =>
            !isSameCell(from, to) && isSameCell(from, current.to),
        );

        if (!next || isSameCell(current.from, current.to)) {
          break;
        }

        if (next === start) {
          return `${start.id} took part in a rotation`;
        }
        current = next;
      }
    }

    return null;
  }

  function* choose<T>(
    options: readonly (readonly T[])[],
  ): Generator<readonly T[]> {
    const [first, ...rest] = options;

    if (!first) {
      yield [];

      return;
    }

    for (const option of first) {
      for (const remaining of choose(rest)) {
        yield [option, ...remaining];
      }
    }
  }

  it.each([
    ['2 robots on 3×2 with an obstacle', 3, 2, 2, [at(1, 1)]],
    ['3 robots on 3×2', 3, 2, 3, []],
    ['4 robots on 2×2', 2, 2, 4, []],
  ] as const)(
    'stays safe and grants every safe step: %s',
    (_name, width, height, count, blocked) => {
      const grid = new Grid(width, height, blocked);
      const free = Array.from({ length: width * height }, (_, index) =>
        at(index % width, Math.floor(index / width)),
      ).filter((cell) => grid.isFree(cell));
      const placements = [...choose(Array.from({ length: count }, () => free))];
      let situations = 0;

      for (const cells of placements) {
        if (new Set(cells).size < count) {
          continue;
        }
        const robots = cells.map((cell, index) =>
          makeTraveller(String(index), cell, FAR_TARGET),
        );
        const options = robots.map(({ position: { x, y } }) => [
          null,
          at(x, y - 1),
          at(x + 1, y),
          at(x, y + 1),
          at(x - 1, y),
        ]);

        for (const choice of choose<Cell | null>(options)) {
          const steps = robots.flatMap((robot, index) => {
            const to = choice[index];

            return to ? [{ robot, to }] : [];
          });
          const { granted, refused } = resolveCollisions(grid, robots, steps);
          situations += 1;

          if (granted.length + refused.length !== steps.length) {
            expect.fail('a step was lost');
          }
          const violation = findViolation(grid, robots, granted);

          if (violation) {
            expect.fail(violation);
          }

          for (const step of steps) {
            if (
              !granted.includes(step) &&
              findViolation(grid, robots, [...granted, step]) === null
            ) {
              expect.fail(`a safe step of ${step.robot.id} was refused`);
            }
          }
        }
      }

      expect(situations).toBeGreaterThan(400);
    },
  );
});
