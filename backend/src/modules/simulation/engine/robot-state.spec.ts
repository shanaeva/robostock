import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  FAULTY,
  makeRobot,
  makeTraveller,
  waiting,
} from '../../../../test/engine-fixture.js';
import type { EngineRobot } from './robot-state.js';
import {
  canMove,
  compareIds,
  getNextPhase,
  isHolding,
  isSteppingAside,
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

describe('stepping aside', () => {
  const refuge = at(2, 0);

  it.each<[string, Partial<EngineRobot>, boolean, boolean]>([
    ['has no refuge', { refuge: null }, false, false],
    ['is on its way', { refuge }, true, false],
    ['has reached it', { refuge, position: refuge }, false, true],
    ['is idle and on its way', { refuge, phase: 'IDLE' }, true, false],
    ['is loading', { refuge, phase: 'LOADING' }, false, false],
  ])('of a robot that %s', (_name, state, steppingAside, holding) => {
    const robot = makeTraveller('r', at(0, 0), at(9, 9));
    const moved: EngineRobot = Object.assign({}, robot, state);

    expect(isSteppingAside(moved)).toBe(steppingAside);
    expect(isHolding(moved)).toBe(holding);
  });

  it('lets an idle robot move only to its refuge', () => {
    expect(canMove(makeRobot('r', at(0, 0), { refuge }))).toBe(true);
    expect(canMove(makeRobot('r', at(0, 0)))).toBe(false);
  });

  it('never lets a faulty robot step aside', () => {
    const robot = makeRobot('r', at(0, 0), { refuge, condition: FAULTY });

    expect(canMove(robot)).toBe(false);
    expect(isSteppingAside(robot)).toBe(false);
  });
});

describe('getNextPhase', () => {
  const target = at(3, 3);

  it.each([
    ['TO_PICKUP', target, 'LOADING'],
    ['TO_PICKUP', at(3, 2), 'TO_PICKUP'],
    ['LOADING', target, 'TO_DROPOFF'],
    ['TO_DROPOFF', target, 'UNLOADING'],
    ['TO_DROPOFF', at(2, 3), 'TO_DROPOFF'],
    ['UNLOADING', target, 'IDLE'],
    ['IDLE', target, 'IDLE'],
  ] as const)('turns %s at %o into %s', (phase, position, next) => {
    const robot = makeTraveller('r', at(0, 0), target, { phase });

    expect(getNextPhase(robot, position)).toBe(next);
  });

  it.each(['TO_PICKUP', 'LOADING', 'TO_DROPOFF', 'UNLOADING'] as const)(
    'keeps a faulty robot in %s',
    (phase) => {
      const robot = makeTraveller('r', target, target, {
        phase,
        condition: FAULTY,
      });

      expect(getNextPhase(robot, target)).toBe(phase);
    },
  );

  it('keeps a robot without a target in its phase', () => {
    const robot = makeRobot('r', at(0, 0), { phase: 'TO_PICKUP' });

    expect(getNextPhase(robot, at(0, 0))).toBe('TO_PICKUP');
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
