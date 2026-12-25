import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  findStartProblem,
  type StartingRobot,
  type StartingWarehouse,
} from './simulation.start.js';

const task = { id: 'task', pickupX: 2, pickupY: 3, dropoffX: 7, dropoffY: 8 };
const idleRobot: StartingRobot = {
  id: 'robot',
  name: 'R-1',
  x: 4,
  y: 5,
  carriedTaskId: null,
  assignedTask: null,
};
const emptyRobot: StartingRobot = { ...idleRobot, assignedTask: task };
const loadedRobot: StartingRobot = { ...emptyRobot, carriedTaskId: task.id };

const makeWarehouse = (
  overrides: Partial<StartingWarehouse> = {},
): StartingWarehouse => ({
  width: 10,
  height: 10,
  robots: [idleRobot],
  obstacles: [],
  stations: [],
  platforms: [],
  ...overrides,
});

describe('createInitialState', () => {
  it('leaves a robot without a task idle at its saved position', () => {
    expect(createInitialState(idleRobot)).toEqual({
      robotId: 'robot',
      x: 4,
      y: 5,
      phase: 'IDLE',
    });
  });

  it('sends a robot without cargo to the pickup', () => {
    expect(createInitialState(emptyRobot)).toEqual({
      robotId: 'robot',
      x: 4,
      y: 5,
      phase: 'TO_PICKUP',
      targetX: 2,
      targetY: 3,
    });
  });

  it('sends a robot with cargo straight to the dropoff', () => {
    expect(createInitialState(loadedRobot)).toEqual({
      robotId: 'robot',
      x: 4,
      y: 5,
      phase: 'TO_DROPOFF',
      targetX: 7,
      targetY: 8,
    });
  });
});

describe('findStartProblem', () => {
  it.each([
    ['an idle robot', idleRobot],
    ['a robot with a task', emptyRobot],
    ['a robot with cargo', loadedRobot],
  ])('accepts %s', (_name, robot) => {
    expect(findStartProblem(makeWarehouse({ robots: [robot] }))).toBeNull();
  });

  it('rejects a warehouse without robots', () => {
    expect(findStartProblem(makeWarehouse({ robots: [] }))).toBe(
      'На складе нет роботов.',
    );
  });

  it.each([
    [0, 0],
    [9, 9],
    [0, 9],
    [9, 0],
  ])('accepts a robot in the corner cell (%i, %i)', (x, y) => {
    const robots = [{ ...idleRobot, x, y }];
    expect(findStartProblem(makeWarehouse({ robots }))).toBeNull();
  });

  it('accepts the only cell of a 1×1 warehouse', () => {
    const robots = [{ ...idleRobot, x: 0, y: 0 }];
    expect(
      findStartProblem(makeWarehouse({ width: 1, height: 1, robots })),
    ).toBeNull();
  });

  it.each([
    [-1, 0],
    [0, -1],
    [10, 0],
    [0, 10],
  ])('rejects a robot outside the warehouse at (%i, %i)', (x, y) => {
    const robots = [{ ...idleRobot, x, y }];
    expect(findStartProblem(makeWarehouse({ robots }))).toBe(
      `Робот «R-1» стоит в недопустимой клетке (${String(x)}, ${String(y)}).`,
    );
  });

  it.each(['obstacles', 'stations', 'platforms'] as const)(
    'rejects a robot sharing a cell with %s',
    (objects) => {
      expect(
        findStartProblem(makeWarehouse({ [objects]: [{ x: 4, y: 5 }] })),
      ).toBe('Робот «R-1» стоит в недопустимой клетке (4, 5).');
    },
  );

  it('reports the first invalid robot among several', () => {
    const robots = [
      idleRobot,
      { ...idleRobot, name: 'R-2', x: 20 },
      { ...idleRobot, name: 'R-3', x: 30 },
    ];
    expect(findStartProblem(makeWarehouse({ robots }))).toContain('«R-2»');
  });

  it.each([
    ['obstacles', 'pickup', { x: 2, y: 3 }, '(2, 3)'],
    ['obstacles', 'dropoff', { x: 7, y: 8 }, '(7, 8)'],
    ['stations', 'pickup', { x: 2, y: 3 }, '(2, 3)'],
    ['stations', 'dropoff', { x: 7, y: 8 }, '(7, 8)'],
    ['platforms', 'pickup', { x: 2, y: 3 }, '(2, 3)'],
    ['platforms', 'dropoff', { x: 7, y: 8 }, '(7, 8)'],
  ] as const)('rejects %s on the %s of a task', (objects, _, point, cell) => {
    expect(
      findStartProblem(
        makeWarehouse({ robots: [emptyRobot], [objects]: [point] }),
      ),
    ).toBe(
      `Робот «R-1» не может продолжить задание: клетка ${cell} недоступна.`,
    );
  });

  it.each([
    ['pickup', { pickupX: 10 }],
    ['pickup', { pickupY: -1 }],
    ['dropoff', { dropoffX: -1 }],
    ['dropoff', { dropoffY: 10 }],
  ])('rejects a %s outside the warehouse (%#)', (_name, change) => {
    const robots = [{ ...emptyRobot, assignedTask: { ...task, ...change } }];
    expect(findStartProblem(makeWarehouse({ robots }))).toContain(
      'не может продолжить задание',
    );
  });

  it('accepts a target occupied by another robot', () => {
    const robots = [emptyRobot, { ...idleRobot, name: 'R-2', x: 2, y: 3 }];
    expect(findStartProblem(makeWarehouse({ robots }))).toBeNull();
  });

  it('ignores a blocked pickup once the cargo is on the robot', () => {
    expect(
      findStartProblem(
        makeWarehouse({ robots: [loadedRobot], obstacles: [{ x: 2, y: 3 }] }),
      ),
    ).toBeNull();
  });

  it('still rejects a blocked dropoff once the cargo is on the robot', () => {
    expect(
      findStartProblem(
        makeWarehouse({ robots: [loadedRobot], obstacles: [{ x: 7, y: 8 }] }),
      ),
    ).toContain('(7, 8)');
  });
});
