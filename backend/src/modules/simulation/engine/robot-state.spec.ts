import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  FAULTY,
  makeRobot,
  makeTraveller,
  waiting,
} from '../../../../test/engine-fixture.js';
import {
  canMove,
  compareIds,
  isTravelling,
  transition,
} from './robot-state.js';

describe('canMove', () => {
  const modes = [ACTIVE, waiting(3), FAULTY];
  const phases = [
    'IDLE',
    'TO_PICKUP',
    'LOADING',
    'TO_DROPOFF',
    'UNLOADING',
  ] as const;
  const states = modes.flatMap((condition) =>
    phases.map((phase) => [condition.mode, phase, condition] as const),
  );
  const moving = new Set([
    'ACTIVE TO_PICKUP',
    'ACTIVE TO_DROPOFF',
    'WAITING TO_PICKUP',
    'WAITING TO_DROPOFF',
  ]);

  it.each(states)('decides for a robot in %s %s', (mode, phase, condition) => {
    const robot = makeRobot('r', at(0, 0), { condition, phase });

    expect(canMove(robot)).toBe(moving.has(`${mode} ${phase}`));
  });
});

describe('isTravelling', () => {
  it('is true for a moving robot away from its target', () => {
    expect(isTravelling(makeTraveller('r', at(0, 0), at(0, 1)))).toBe(true);
  });

  it.each([
    ['without a target', makeRobot('r', at(0, 0), { phase: 'TO_PICKUP' })],
    ['on its target', makeTraveller('r', at(2, 3), at(2, 3))],
    [
      'that is faulty',
      makeTraveller('r', at(0, 0), at(1, 1), { condition: FAULTY }),
    ],
    [
      'that is loading',
      makeTraveller('r', at(0, 0), at(1, 1), { phase: 'LOADING' }),
    ],
  ])('is false for a robot %s', (_name, robot) => {
    expect(isTravelling(robot)).toBe(false);
  });

  it.each([at(2, 4), at(3, 3)])(
    'is true when only one coordinate matches the target %o',
    (target) => {
      expect(isTravelling(makeTraveller('r', at(2, 3), target))).toBe(true);
    },
  );
});

describe('transition', () => {
  const applied = { type: 'STEP_APPLIED' } as const;
  const denied = { type: 'STEP_DENIED', reason: 'SWAP_CONFLICT' } as const;

  it.each([
    ['ACTIVE stays ACTIVE after a step', ACTIVE, applied, ACTIVE],
    ['WAITING becomes ACTIVE after a step', waiting(3), applied, ACTIVE],
    [
      'ACTIVE starts WAITING at the current tick',
      ACTIVE,
      denied,
      waiting(7, 'SWAP_CONFLICT'),
    ],
    [
      'WAITING keeps its start and takes the new reason',
      waiting(3, 'LOWER_PRIORITY'),
      denied,
      waiting(3, 'SWAP_CONFLICT'),
    ],
    [
      'WAITING keeps a start at tick zero',
      waiting(0),
      denied,
      waiting(0, 'SWAP_CONFLICT'),
    ],
    ['FAULTY ignores a step', FAULTY, applied, FAULTY],
    ['FAULTY ignores a refusal', FAULTY, denied, FAULTY],
  ])('%s', (_name, from, event, to) => {
    expect(transition(from, event, 7)).toEqual(to);
  });

  it('returns only the condition of a full robot', () => {
    const robot = makeTraveller('r', at(0, 0), at(1, 1));

    expect(transition(robot, applied, 7)).toEqual(ACTIVE);
  });
});

describe('compareIds', () => {
  it('orders ids the same way from any starting order', () => {
    const ids = ['b', 'a', 'c'].map((id) => ({ id }));

    expect(ids.toSorted(compareIds).map(({ id }) => id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(ids.toReversed().sort(compareIds)).toEqual(ids.toSorted(compareIds));
  });
});
