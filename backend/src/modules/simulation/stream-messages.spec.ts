import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  at,
  FAULTY,
  makeRobot,
  makeTraveller,
  waiting,
} from '../../../test/engine-fixture.js';
import type { PhaseChange, TickResult } from './engine/deliveries.js';
import type { EngineRobot } from './engine/robot-state.js';
import { toStreamEvents } from './stream-messages.js';

const task = {
  id: 'task',
  pickup: at(1, 0),
  dropoff: at(5, 0),
  pickupPlatformId: 'from',
  dropoffPlatformId: 'to',
};

const toResult = (result: Partial<TickResult>): TickResult => ({
  assignments: [],
  outcomes: [],
  phaseChanges: [],
  slowRobots: [],
  plannedRobots: [],
  abandonedTrips: [],
  ...result,
});

const outcomeOf = (id: string, from = at(0, 0), to = at(1, 0)) => ({
  ...ACTIVE,
  robot: makeRobot(id, from),
  position: to,
  newPath: null,
  alert: null,
});

const changeOf = (
  phase: EngineRobot['phase'],
  next: EngineRobot['phase'],
  changedTask: PhaseChange['task'] = task,
): PhaseChange => ({
  robot: makeRobot('a', at(1, 0), { phase }),
  task: changedTask,
  position: at(1, 0),
  phase: next,
  target: null,
});

describe('toStreamEvents', () => {
  it('reports the robots that moved, in order', () => {
    const outcomes = [
      outcomeOf('a'),
      outcomeOf('b', at(3, 3), at(3, 3)),
      outcomeOf('c', at(2, 1), at(2, 0)),
    ];

    expect(toStreamEvents('run', 7, [], toResult({ outcomes }))).toEqual([
      {
        event: 'robot.moved',
        runId: 'run',
        robotId: 'a',
        tick: 7,
        from: at(0, 0),
        to: at(1, 0),
      },
      {
        event: 'robot.moved',
        runId: 'run',
        robotId: 'c',
        tick: 7,
        from: at(2, 1),
        to: at(2, 0),
      },
    ]);
  });

  const cargo = {
    runId: 'run',
    robotId: 'a',
    taskId: 'task',
    tick: 7,
    position: at(1, 0),
  };

  it.each([
    [
      changeOf('LOADING', 'TO_DROPOFF'),
      {
        ...cargo,
        event: 'robot.loaded',
        carriedTaskId: 'task',
        hasCargo: true,
        pickupPlatformId: 'from',
      },
    ],
    [
      changeOf('UNLOADING', 'IDLE'),
      {
        ...cargo,
        event: 'robot.unloaded',
        carriedTaskId: null,
        hasCargo: false,
        dropoffPlatformId: 'to',
      },
    ],
  ])('reports finished work with cargo', (change, expected) => {
    expect(
      toStreamEvents('run', 7, [], toResult({ phaseChanges: [change] })),
    ).toEqual([expected]);
  });

  it.each([
    changeOf('LOADING', 'TO_DROPOFF', {
      ...task,
      pickupPlatformId: null,
      dropoffPlatformId: null,
    }),
    changeOf('UNLOADING', 'IDLE', {
      id: 'task',
      pickup: at(1, 0),
      dropoff: at(5, 0),
    }),
  ])('leaves out platforms it does not know', (change) => {
    const [event] = toStreamEvents(
      'run',
      7,
      [],
      toResult({ phaseChanges: [change] }),
    );

    expect(Object.keys(event ?? {}).sort()).toEqual(
      [...Object.keys(cargo), 'carriedTaskId', 'event', 'hasCargo'].sort(),
    );
  });

  it.each([
    changeOf('IDLE', 'TO_PICKUP'),
    changeOf('TO_PICKUP', 'LOADING'),
    changeOf('TO_DROPOFF', 'UNLOADING'),
  ])('is silent about other phases', (change) => {
    expect(
      toStreamEvents('run', 7, [], toResult({ phaseChanges: [change] })),
    ).toEqual([]);
  });

  describe('state changes', () => {
    const { pickup, dropoff } = task;
    const track = (
      old: EngineRobot,
      result: Partial<TickResult>,
      planned = old,
    ) =>
      toStreamEvents(
        'run',
        7,
        [old],
        toResult({ plannedRobots: [planned], ...result }),
      );
    const stateOf = (details: object) => ({
      event: 'robot.state_changed',
      runId: 'run',
      robotId: 'a',
      tick: 7,
      mode: 'ACTIVE',
      target: null,
      currentTaskId: null,
      carriedTaskId: null,
      hasCargo: false,
      ...details,
    });
    const busy = makeTraveller('a', at(0, 0), pickup, { task });
    const changeTo = (
      robot: EngineRobot,
      phase: EngineRobot['phase'],
      target: EngineRobot['target'],
    ): PhaseChange => ({
      robot,
      task: robot.task,
      position: robot.position,
      phase,
      target,
    });

    it('are not reported while nothing changes', () => {
      for (const robot of [
        busy,
        makeRobot('a', at(0, 0)),
        makeRobot('a', at(0, 0), { phase: 'PARKED' }),
        makeRobot('a', at(0, 0), { condition: FAULTY }),
      ]) {
        expect(track(robot, {})).toEqual([]);
      }
    });

    it('report a new task', () => {
      const idle = makeRobot('a', at(0, 0), { phase: 'PARKED' });

      expect(track(idle, {}, busy)).toEqual([
        stateOf({
          phase: 'TO_PICKUP',
          status: 'BUSY',
          target: pickup,
          currentTaskId: 'task',
        }),
      ]);
    });

    it('report a wait and its end', () => {
      const outcome = {
        robot: busy,
        position: at(0, 0),
        newPath: null,
        alert: null,
      };
      const stuck = { ...busy, ...waiting(3) };

      expect(
        track(busy, { outcomes: [{ ...outcome, ...waiting(7) }] }),
      ).toEqual([
        stateOf({
          phase: 'TO_PICKUP',
          mode: 'WAITING',
          status: 'WAITING',
          target: pickup,
          currentTaskId: 'task',
        }),
      ]);
      expect(
        track(stuck, { outcomes: [{ ...outcome, ...waiting(3) }] }),
      ).toEqual([]);
      expect(
        track(stuck, { outcomes: [{ ...outcome, ...ACTIVE }] }),
      ).toMatchObject([{ mode: 'ACTIVE', status: 'BUSY' }]);
    });

    it.each([
      ['LOADING', 'TO_DROPOFF', dropoff, 'task', 'task'],
      ['TO_DROPOFF', 'UNLOADING', dropoff, 'task', 'task'],
      ['TO_PICKUP', 'LOADING', pickup, 'task', null],
      ['UNLOADING', 'IDLE', null, null, null],
    ] as const)(
      'report the cargo on the way from %s to %s',
      (from, to, target, currentTaskId, carriedTaskId) => {
        const robot = { ...busy, phase: from };
        const events = track(robot, {
          phaseChanges: [changeTo(robot, to, target)],
        });

        expect(events.at(-1)).toEqual(
          stateOf({
            phase: to,
            status: to === 'IDLE' ? 'FREE' : 'BUSY',
            target,
            currentTaskId,
            carriedTaskId,
            hasCargo: carriedTaskId !== null,
          }),
        );
      },
    );

    it('report a trip to the charger, a new cell and the arrival', () => {
      const idle = makeRobot('a', at(0, 0));
      const onTrip = (target: EngineRobot['target']) => ({
        ...idle,
        phase: 'RETURNING_TO_CHARGER' as const,
        target,
      });
      const first = onTrip(at(4, 0));
      const second = onTrip(at(0, 4));
      const third = onTrip(at(4, 4));
      const trip = (
        old: EngineRobot,
        planned: EngineRobot,
        phase: EngineRobot['phase'],
        target: EngineRobot['target'],
      ) =>
        track(old, { phaseChanges: [changeTo(old, phase, target)] }, planned);

      expect(trip(idle, first, 'RETURNING_TO_CHARGER', at(4, 0))).toEqual([
        stateOf({
          phase: 'RETURNING_TO_CHARGER',
          status: 'FREE',
          target: at(4, 0),
        }),
      ]);
      expect(
        trip(first, third, 'RETURNING_TO_CHARGER', at(4, 4)),
      ).toMatchObject([{ target: at(4, 4) }]);
      expect(
        trip(second, third, 'RETURNING_TO_CHARGER', at(4, 4)),
      ).toMatchObject([{ target: at(4, 4) }]);
      expect(trip(first, first, 'PARKED', null)).toEqual([
        stateOf({ phase: 'PARKED', status: 'FREE' }),
      ]);
    });

    it('come last and by robot id', () => {
      const robots = ['b', 'a'].map((id) => makeRobot(id, at(0, 0)));
      const result = toResult({
        plannedRobots: robots.map((robot) => ({
          ...robot,
          phase: 'PARKED' as const,
        })),
        outcomes: [outcomeOf('b')],
        phaseChanges: [changeOf('LOADING', 'TO_DROPOFF')],
      });

      expect(
        toStreamEvents('run', 7, robots, result).map(({ event, robotId }) => [
          event,
          robotId,
        ]),
      ).toEqual([
        ['robot.moved', 'b'],
        ['robot.loaded', 'a'],
        ['robot.state_changed', 'a'],
        ['robot.state_changed', 'b'],
      ]);
    });
  });

  it('reports moves before cargo', () => {
    const result = toResult({
      outcomes: [outcomeOf('b')],
      phaseChanges: [changeOf('LOADING', 'TO_DROPOFF')],
    });

    expect(
      toStreamEvents('run', 7, [], result).map(({ event }) => event),
    ).toEqual(['robot.moved', 'robot.loaded']);
  });
});
