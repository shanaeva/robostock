import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { Grid, isSameCell } from '../src/modules/simulation/engine/grid.js';
import { STALLED_AFTER_TICKS } from '../src/modules/simulation/engine/simulation-engine.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import { SimulationService } from '../src/modules/simulation/simulation.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  at,
  createRandom,
  EngineSimulation,
  makeTraveller,
} from './engine-fixture.js';
import {
  createMapWorld,
  createUser,
  findEvents,
  findRobot,
  queueOnWarehouse,
  startTestApp,
  type MapWorld,
  type TestApp,
} from './simulation-fixture.js';

describe('Simulation ticks with PostgreSQL', () => {
  const ownerEmail = 'ticks-owner@example.com';
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let world: MapWorld;
  let runId: string;

  const simulation = () => app.get(SimulationService);
  const tick = (target = { runId, warehouseId: world.warehouseId }) =>
    app.get(SimulationTickService).tick({ ...target, ownerId });
  const tickTimes = async (count: number) => {
    for (let index = 0; index < count; index += 1) {
      expect(await tick()).toBe(true);
    }
  };
  const start = async () => {
    const run = await simulation().start(ownerId, world.warehouseId, {
      tickDurationMs: 500,
    });
    runId = run.id;
  };
  const startMap = async (
    rows: readonly string[],
    trips?: Readonly<Record<string, string>>,
  ) => {
    world = await createMapWorld(prisma, ownerId, rows, trips);
    await start();
  };
  const boot = async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
  };

  const findRun = (id = runId) =>
    prisma.simulationRun.findUniqueOrThrow({ where: { id } });
  const stateOf = (letter: string) => ({
    simulationRunId_robotId: {
      simulationRunId: runId,
      robotId: world.robotId(letter),
    },
  });
  const findRuntime = (letter: string) =>
    prisma.robotRuntimeState.findUniqueOrThrow({ where: stateOf(letter) });
  const findPosition = async (letter: string) => {
    const { x, y } = await findRuntime(letter);

    return { x, y };
  };
  const findRoutes = (letter: string) =>
    prisma.route.findMany({
      where: { simulationRunId: runId, robotId: world.robotId(letter) },
      orderBy: { createdTick: 'asc' },
      include: { steps: { orderBy: { stepNumber: 'asc' } } },
    });
  const findAlerts = () =>
    prisma.alert.findMany({
      where: { simulationRunId: runId },
      orderBy: { robotId: 'asc' },
    });
  const findRobotEvents = async (letter: string) => {
    const events = await prisma.simulationEvent.findMany({
      where: { simulationRunId: runId, robotId: world.robotId(letter) },
      orderBy: { sequence: 'asc' },
    });

    return events.map((event) => [
      event.eventType,
      Number(event.tick),
      event.payload,
    ]);
  };
  const snapshot = async () => ({
    run: await findRun(),
    states: await prisma.robotRuntimeState.findMany({
      where: { simulationRunId: runId },
      orderBy: { robotId: 'asc' },
    }),
    routes: await prisma.route.findMany({
      where: { simulationRunId: runId },
      orderBy: { id: 'asc' },
      include: { steps: { orderBy: { stepNumber: 'asc' } } },
    }),
    events: await findEvents(prisma, runId),
    alerts: await findAlerts(),
    robots: await prisma.robot.findMany({
      where: { warehouseId: world.warehouseId },
      orderBy: { id: 'asc' },
    }),
    tasks: await prisma.transportTask.findMany({
      where: { warehouseId: world.warehouseId },
      orderBy: { id: 'asc' },
    }),
  });

  beforeAll(async () => {
    await boot();
    ownerId = (await createUser(prisma, ownerEmail)).id;
  });

  afterEach(async () => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  describe('movement', () => {
    it('moves a robot by one cell and saves everything about the tick', async () => {
      await startMap(['a..A'], { a: 'A' });

      expect(await tick()).toBe(true);

      expect(await findRun()).toMatchObject({
        status: 'RUNNING',
        currentTick: 1n,
      });
      expect(await findRuntime('a')).toMatchObject({
        x: 1,
        y: 0,
        targetX: 3,
        targetY: 0,
        phase: 'TO_PICKUP',
        mode: 'ACTIVE',
        waitReason: null,
        waitingSinceTick: null,
        updatedTick: 1n,
      });
      const assignment = await prisma.taskAssignment.findFirstOrThrow({
        where: { simulationRunId: runId },
      });
      const routes = await findRoutes('a');
      expect(routes).toMatchObject([
        {
          assignmentId: assignment.id,
          targetX: 3,
          targetY: 0,
          currentStep: 1,
          algorithm: 'BFS',
          status: 'ACTIVE',
          createdTick: 1n,
        },
      ]);
      expect(
        routes[0]?.steps.map(({ stepNumber, x, y }) => [stepNumber, x, y]),
      ).toEqual([
        [0, 0, 0],
        [1, 1, 0],
        [2, 2, 0],
        [3, 3, 0],
      ]);
      expect(await findRobotEvents('a')).toEqual([]);
    });

    it('leaves the saved position of the robot alone until the stop', async () => {
      await startMap(['a..A'], { a: 'A' });
      await tickTimes(2);

      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        x: 0,
        y: 0,
      });

      await simulation().stop(ownerId, runId);

      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        x: 2,
        y: 0,
      });
    });

    it('stops at the target, completes the route and keeps the task', async () => {
      await startMap(['a..A'], { a: 'A' });
      const { tasks } = await snapshot();

      await tickTimes(3);

      expect(await findRuntime('a')).toMatchObject({
        x: 3,
        y: 0,
        phase: 'LOADING',
        mode: 'ACTIVE',
        updatedTick: 3n,
      });
      expect(await findRoutes('a')).toMatchObject([
        { status: 'COMPLETED', currentStep: 3 },
      ]);
      expect(await findRun()).toMatchObject({ currentTick: 3n });
      expect((await snapshot()).tasks).toEqual(tasks);
    });

    it('never drives through obstacles, stations or platforms', async () => {
      await startMap(['a#+=A', '.....'], { a: 'A' });

      await tickTimes(6);

      expect(await findPosition('a')).toEqual(world.find('A'));
      const [route] = await findRoutes('a');
      expect(route?.steps.map(({ x, y }) => [x, y])).toEqual([
        [0, 0],
        [0, 1],
        [1, 1],
        [2, 1],
        [3, 1],
        [4, 1],
        [4, 0],
      ]);
    });

    it.each([
      ['obstacle', '#'],
      ['station', '+'],
      ['platform', '='],
    ])('does not drive through a closing %s', async (_name, symbol) => {
      await startMap([`a${symbol}A`], { a: 'A' });

      await tickTimes(5);

      expect(await findRuntime('a')).toMatchObject({
        x: 0,
        mode: 'WAITING',
        waitReason: 'NO_PATH',
        waitingSinceTick: 1n,
      });
      expect(await findRoutes('a')).toEqual([]);
    });

    it('takes a loaded robot to the dropoff', async () => {
      world = await createMapWorld(prisma, ownerId, ['B.a.A'], { a: 'A' });
      const { x: dropoffX, y: dropoffY } = world.find('B');
      const taskId = world.taskIds.get('a') ?? '';
      await prisma.transportTask.update({
        where: { id: taskId },
        data: { dropoffX, dropoffY },
      });
      await prisma.robot.update({
        where: { id: world.robotId('a') },
        data: { carriedTaskId: taskId },
      });
      await start();

      await tick();
      expect(await findRuntime('a')).toMatchObject({
        x: 1,
        phase: 'TO_DROPOFF',
      });
      await tick();

      expect(await findRuntime('a')).toMatchObject({
        x: 0,
        phase: 'UNLOADING',
      });
      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        carriedTaskId: taskId,
      });
    });

    it.each([
      ['in the same row', ['A..a..B'], at(2, 0), at(3, 0), at(4, 0)],
      [
        'in the same column',
        ['A', '.', '.', 'a', '.', '.', 'B'],
        at(0, 2),
        at(0, 3),
        at(0, 4),
      ],
    ])(
      'turns to a new target %s and drops the old route',
      async (_name, rows, onTheOldWay, atTheStart, onTheNewWay) => {
        await startMap(rows, { a: 'A' });
        await tick();
        expect(await findPosition('a')).toEqual(onTheOldWay);
        const { x: targetX, y: targetY } = world.find('B');
        await prisma.robotRuntimeState.update({
          where: stateOf('a'),
          data: { targetX, targetY },
        });

        await tick();
        expect(await findPosition('a')).toEqual(atTheStart);
        await tick();

        expect(await findPosition('a')).toEqual(onTheNewWay);
        expect(await findRoutes('a')).toMatchObject([
          { status: 'REPLACED', currentStep: 1 },
          { status: 'ACTIVE', currentStep: 2, targetX, targetY },
        ]);
      },
    );

    it('leaves robots without a task where they are', async () => {
      await startMap(['a.b']);
      const before = await snapshot();

      await tickTimes(3);

      expect(await snapshot()).toEqual({
        ...before,
        run: { ...before.run, currentTick: 3n },
      });
    });

    it('moves a column of robots within a single tick', async () => {
      await startMap(['dcba.DCBA'], { a: 'A', b: 'B', c: 'C', d: 'D' });

      await tick();

      expect(await Promise.all(['a', 'b', 'c', 'd'].map(findPosition))).toEqual(
        [at(4, 0), at(3, 0), at(2, 0), at(1, 0)],
      );
    });

    it('is not affected by other warehouses and does not affect them', async () => {
      await startMap(['a..A'], { a: 'A' });
      const other = { world, runId };
      await createMapWorld(prisma, ownerId, ['.##.']);
      await startMap(['a..A'], { a: 'A' });

      await tickTimes(2);

      expect(await findPosition('a')).toEqual(at(2, 0));
      world = other.world;
      runId = other.runId;
      expect(await findPosition('a')).toEqual(at(0, 0));
      expect(await findRun()).toMatchObject({ currentTick: 0n });
    });
  });

  describe('conflicts', () => {
    it('saves a wait, its reason and its end', async () => {
      await startMap(['.B.', 'a.A', '.b.'], { a: 'A', b: 'B' });

      await tick();

      expect(await findPosition('a')).toEqual(at(1, 1));
      expect(await findRuntime('b')).toMatchObject({
        x: 1,
        y: 2,
        mode: 'WAITING',
        waitReason: 'LOWER_PRIORITY',
        waitingSinceTick: 1n,
        updatedTick: 1n,
      });

      await tick();

      expect(await findRuntime('b')).toMatchObject({
        x: 1,
        y: 1,
        mode: 'ACTIVE',
        waitReason: null,
        waitingSinceTick: null,
        updatedTick: 2n,
      });
      expect(await findRobotEvents('b')).toEqual([
        ['ROBOT_WAITING', 1, { reason: 'LOWER_PRIORITY' }],
        ['ROBOT_RESUMED', 2, null],
      ]);
      expect(await findRobotEvents('a')).toEqual([
        ['ROBOT_PHASE_CHANGED', 2, { from: 'TO_PICKUP', to: 'LOADING' }],
      ]);
    });

    it('replaces the route of a robot that gives way', async () => {
      await startMap(['......', 'B.ab.A', '......'], { a: 'A', b: 'B' });

      await tickTimes(3);
      expect(await findRuntime('a')).toMatchObject({
        mode: 'WAITING',
        waitReason: 'SWAP_CONFLICT',
      });
      await tick();

      expect(await findPosition('a')).toEqual(at(3, 1));
      expect(await findPosition('b')).toEqual(at(3, 0));
      expect(await findRoutes('a')).toMatchObject([
        { status: 'ACTIVE', currentStep: 1, createdTick: 1n },
      ]);
      expect(await findRoutes('b')).toMatchObject([
        { status: 'REPLACED', currentStep: 0, createdTick: 1n },
        { status: 'ACTIVE', currentStep: 1, createdTick: 4n },
      ]);
      expect(await findRobotEvents('b')).toEqual([
        ['ROBOT_WAITING', 1, { reason: 'SWAP_CONFLICT' }],
        ['ROUTE_REPLANNED', 4, { reason: 'SWAP_CONFLICT' }],
        ['ROBOT_RESUMED', 4, null],
      ]);

      await tickTimes(2);
      expect(await findPosition('a')).toEqual(world.find('A'));
      await tickTimes(2);
      expect(await findPosition('b')).toEqual(world.find('B'));
      expect((await findRoutes('b')).map(({ status }) => status)).toEqual([
        'REPLACED',
        'COMPLETED',
      ]);
    });

    it('closes the alert of the robot that continues and no other', async () => {
      await startMap(['ab.A', '####', 'cd.C'], { a: 'A', c: 'C' });
      await tickTimes(STALLED_AFTER_TICKS + 1);
      expect(await findAlerts()).toMatchObject([
        { robotId: world.robotId('a'), status: 'OPEN', resolvedAt: null },
        { robotId: world.robotId('c'), status: 'OPEN', resolvedAt: null },
      ]);

      const move = (x: number) =>
        prisma.robotRuntimeState.update({ where: stateOf('b'), data: { x } });
      await move(2);
      await tick();

      const [closed, open] = await findAlerts();
      expect(closed).toMatchObject({ status: 'RESOLVED' });
      expect(open).toMatchObject({ status: 'OPEN', resolvedAt: null });

      await tickTimes(STALLED_AFTER_TICKS + 1);
      await move(0);
      await tick();

      expect(await findAlerts()).toMatchObject([
        { status: 'RESOLVED', resolvedAt: closed?.resolvedAt },
        { status: 'RESOLVED' },
        { robotId: world.robotId('c'), status: 'OPEN' },
      ]);
    });

    it('refuses a rotation of four robots', async () => {
      await startMap(['ab', 'dc']);
      const letters = ['a', 'b', 'c', 'd'];

      for (const [index, letter] of letters.entries()) {
        const next = world.find(letters[(index + 1) % 4] ?? '');
        await prisma.robotRuntimeState.update({
          where: stateOf(letter),
          data: { phase: 'TO_PICKUP', targetX: next.x, targetY: next.y },
        });
      }

      await tickTimes(3);

      for (const letter of letters) {
        expect(await findPosition(letter)).toEqual(world.find(letter));
        expect(await findRuntime(letter)).toMatchObject({
          waitReason: 'CYCLE_REJECTED',
        });
      }
    });

    it('reports a deadlock once and closes the alert when it ends', async () => {
      await startMap(['ab.'], { a: 'b', b: 'a' });
      await prisma.transportTask.create({
        data: {
          warehouseId: world.warehouseId,
          pickupX: 2,
          pickupY: 0,
          dropoffX: 0,
          dropoffY: 0,
        },
      });
      await tickTimes(STALLED_AFTER_TICKS);
      expect(await findAlerts()).toEqual([]);

      await tickTimes(STALLED_AFTER_TICKS);

      const opened = await findAlerts();
      const since = Number((await findRuntime('a')).waitingSinceTick);
      expect(opened).toMatchObject(
        ['a', 'b'].map((letter) => ({
          robotId: world.robotId(letter),
          category: 'DEADLOCK',
          severity: 'CRITICAL',
          status: 'OPEN',
          message: `Робот «${letter}» и другой робот перекрыли друг другу путь.`,
          createdTick: BigInt(since + STALLED_AFTER_TICKS),
          resolvedAt: null,
        })),
      );
      expect(await findRobotEvents('a')).toEqual([
        ['ROBOT_WAITING', since, { reason: 'SWAP_CONFLICT' }],
        [
          'DEADLOCK_DETECTED',
          since + STALLED_AFTER_TICKS,
          { reason: 'SWAP_CONFLICT' },
        ],
      ]);

      await prisma.route.updateMany({
        where: { simulationRunId: runId, robotId: world.robotId('b') },
        data: { status: 'REPLACED' },
      });
      await prisma.robotRuntimeState.update({
        where: stateOf('b'),
        data: { targetX: 2, targetY: 0 },
      });
      await tickTimes(3);

      expect(await findAlerts()).toMatchObject(
        opened.map(({ id }) => ({
          id,
          status: 'RESOLVED',
          resolvedAt: expect.any(Date) as Date,
        })),
      );
    });

    it('reports an unreachable target at once', async () => {
      await startMap(['a.#A'], { a: 'A' });

      await tickTimes(STALLED_AFTER_TICKS * 2);

      expect(await findAlerts()).toMatchObject([
        {
          robotId: world.robotId('a'),
          category: 'UNREACHABLE_TARGET',
          severity: 'CRITICAL',
          status: 'OPEN',
          message: 'Робот «a» не может добраться до клетки (3, 0): пути нет.',
          createdTick: 1n,
        },
      ]);
    });

    it.each([
      ['ACTIVE', 'STARVATION', 'слишком долго ждёт свободной клетки.'],
      ['FAULTY', 'BLOCKED_BY_FAULTY_ROBOT', 'перекрыт неисправным роботом.'],
    ] as const)(
      'reports a long wait for an %s robot',
      async (mode, category, message) => {
        await startMap(['ab.A'], { a: 'A' });
        await prisma.robotRuntimeState.update({
          where: stateOf('b'),
          data: { mode },
        });

        await tickTimes(STALLED_AFTER_TICKS + 1);

        expect(await findAlerts()).toMatchObject([
          {
            robotId: world.robotId('a'),
            category,
            severity: 'WARNING',
            message: expect.stringContaining(message) as string,
          },
        ]);
        expect((await findRobotEvents('a')).map(([type]) => type)).toEqual([
          'ROBOT_WAITING',
        ]);
      },
    );

    it('never moves a faulty robot and drives others around it', async () => {
      await startMap(['....', 'ab.A', '....'], { a: 'A', b: 'A' });
      await prisma.robotRuntimeState.update({
        where: stateOf('b'),
        data: { mode: 'FAULTY' },
      });
      const before = await findRuntime('b');

      await tickTimes(5);

      expect(await findRuntime('b')).toEqual(before);
      expect(await findPosition('a')).toEqual(world.find('A'));
    });
  });

  describe('lifecycle', () => {
    beforeEach(() => startMap(['a.........A'], { a: 'A' }));

    it('does not tick while paused and continues where it was', async () => {
      await tickTimes(3);
      await simulation().pause(ownerId, runId);
      const paused = await snapshot();

      expect([await tick(), await tick()]).toEqual([false, false]);
      expect(await snapshot()).toEqual(paused);

      await simulation().resume(ownerId, runId);
      await tick();

      expect(await findRun()).toMatchObject({ currentTick: 4n });
      expect(await findPosition('a')).toEqual(at(4, 0));
      expect(await findRoutes('a')).toMatchObject([
        { status: 'ACTIVE', currentStep: 4 },
      ]);
    });

    it('does not tick after the stop', async () => {
      await tickTimes(3);
      await simulation().stop(ownerId, runId);
      const stopped = await snapshot();

      expect(await tick()).toBe(false);

      expect(await snapshot()).toEqual(stopped);
    });

    it('records lifecycle events at the tick they happened', async () => {
      await tickTimes(3);
      await simulation().pause(ownerId, runId);
      await simulation().resume(ownerId, runId);
      await tickTimes(2);
      await simulation().stop(ownerId, runId);

      const events = await findEvents(prisma, runId);
      expect(events.map((event) => [event.eventType, event.tick])).toEqual([
        ['SIMULATION_STARTED', 0n],
        ['SIMULATION_PAUSED', 3n],
        ['SIMULATION_RESUMED', 3n],
        ['SIMULATION_STOPPED', 5n],
      ]);
    });

    it('starts a new run from the saved position with a new route', async () => {
      await tickTimes(4);
      await simulation().stop(ownerId, runId);
      const oldRunId = runId;
      const oldRoutes = await findRoutes('a');
      await start();
      await tick();

      expect(await findRun()).toMatchObject({ currentTick: 1n });
      expect(await findPosition('a')).toEqual(at(5, 0));
      const newRoutes = await findRoutes('a');
      expect(newRoutes).toMatchObject([
        { status: 'ACTIVE', currentStep: 1, createdTick: 1n },
      ]);
      expect(newRoutes[0]?.steps).toHaveLength(7);
      runId = oldRunId;
      expect(await findRoutes('a')).toEqual(oldRoutes);
      expect(oldRoutes).toMatchObject([{ status: 'REPLACED' }]);
    });

    it('ignores an unknown run, a foreign owner and a deleted warehouse', async () => {
      const { warehouseId } = world;
      const before = await snapshot();
      const ticks = app.get(SimulationTickService);

      expect(await tick({ runId: randomUUID(), warehouseId })).toBe(false);
      expect(
        await ticks.tick({ runId, warehouseId, ownerId: randomUUID() }),
      ).toBe(false);
      expect(await snapshot()).toEqual(before);

      await prisma.warehouse.delete({ where: { id: warehouseId } });
      expect(await tick()).toBe(false);
    });
  });

  describe('concurrency', () => {
    beforeEach(() => startMap(['a.........A'], { a: 'A' }));

    const queue = (...operations: (() => Promise<unknown>)[]) =>
      queueOnWarehouse(prisma, world.warehouseId, operations);
    const pause = () => simulation().pause(ownerId, runId);
    const resume = () => simulation().resume(ownerId, runId);
    const stop = () => simulation().stop(ownerId, runId);

    it('applies simultaneous ticks one after another', async () => {
      await Promise.all(Array.from({ length: 6 }, () => tick()));

      expect(await findRun()).toMatchObject({ currentTick: 6n });
      expect(await findPosition('a')).toEqual(at(6, 0));
      expect(await findRoutes('a')).toMatchObject([
        { status: 'ACTIVE', currentStep: 6 },
      ]);
    });

    it('saves a tick that comes before the stop', async () => {
      await tickTimes(2);

      const [ticked, stopped] = await queue(() => tick(), stop);

      expect(ticked).toBe(true);
      expect(stopped).toMatchObject({ status: 'STOPPED', currentTick: 3 });
      expect(await findPosition('a')).toEqual(at(3, 0));
      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        x: 3,
        y: 0,
      });
    });

    it('drops a tick that comes after the stop', async () => {
      await tickTimes(2);

      const [stopped, ticked] = await queue(stop, () => tick());

      expect(ticked).toBe(false);
      expect(stopped).toMatchObject({ status: 'STOPPED', currentTick: 2 });
      expect(await findPosition('a')).toEqual(at(2, 0));
      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        x: 2,
        y: 0,
      });
    });

    it('drops a tick that comes after the pause', async () => {
      await tickTimes(2);

      const [paused, ticked] = await queue(pause, () => tick());

      expect(paused).toMatchObject({ status: 'PAUSED', currentTick: 2 });
      expect(ticked).toBe(false);
      expect(await findPosition('a')).toEqual(at(2, 0));
    });

    it('applies a tick that comes after the resume', async () => {
      await tickTimes(2);
      await pause();

      const [resumed, ticked] = await queue(resume, () => tick());

      expect(resumed).toMatchObject({ status: 'RUNNING', currentTick: 2 });
      expect(ticked).toBe(true);
      expect(await findPosition('a')).toEqual(at(3, 0));
    });

    it('drops a tick of the old run after a restart', async () => {
      const oldRun = { runId, warehouseId: world.warehouseId };
      await tickTimes(2);

      const results = await queue(stop, start, () => tick(oldRun));

      expect(results[2]).toBe(false);
      expect(await findPosition('a')).toEqual(at(2, 0));
      expect(await findRun(oldRun.runId)).toMatchObject({ currentTick: 2n });
    });

    it('stays consistent in a burst of ticks and commands', async () => {
      await Promise.allSettled([
        ...Array.from({ length: 4 }, () => tick()),
        pause(),
        tick(),
        resume(),
        tick(),
        tick(),
      ]);
      await stop();

      const { run, states, routes, robots, events } = await snapshot();
      const moves = Number(run.currentTick);
      expect(run.status).toBe('STOPPED');
      expect(states).toMatchObject([{ x: moves, y: 0 }]);
      expect(robots).toMatchObject([{ x: moves, y: 0 }]);
      expect(routes.map(({ currentStep }) => currentStep)).toEqual(
        moves === 0 ? [] : [moves],
      );
      expect(events.at(-1)).toMatchObject({
        eventType: 'SIMULATION_STOPPED',
        tick: run.currentTick,
      });
    });
  });

  describe('when the database fails', () => {
    const failOn = async (table: string, operation: string) => {
      await prisma.$executeRawUnsafe(`
        CREATE FUNCTION fail_tick() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TRIGGER fail_tick AFTER ${operation} ON ${table}
        FOR EACH STATEMENT EXECUTE FUNCTION fail_tick()
      `);
    };
    const repair = () =>
      prisma.$executeRaw`DROP FUNCTION IF EXISTS fail_tick CASCADE`;
    const rows = ['a..A....', '#######.', 'bd.D....', '########', 'c#C.....'];

    beforeEach(() => startMap(rows, { a: 'A', b: 'D', c: 'C' }));
    afterEach(repair);

    it.each([
      ['robot_runtime_states', 'UPDATE'],
      ['routes', 'INSERT'],
      ['routes', 'UPDATE'],
      ['route_steps', 'INSERT'],
      ['alerts', 'INSERT'],
      ['simulation_events', 'INSERT'],
      ['simulation_runs', 'UPDATE'],
    ])(
      'leaves nothing of a tick behind when %s fails to %s',
      async (table, operation) => {
        const before = await snapshot();
        await failOn(table, operation);

        await expect(tick()).rejects.toThrow('injected failure');
        expect(await snapshot()).toEqual(before);

        await repair();
        await tick();

        expect(await findRun()).toMatchObject({ currentTick: 1n });
        expect(await findPosition('a')).toEqual(at(1, 0));
        expect(await findPosition('b')).toEqual(world.find('b'));
        expect(await findAlerts()).toHaveLength(1);
        expect(await findRoutes('a')).toHaveLength(1);
      },
    );

    it('keeps earlier ticks when a later one fails', async () => {
      await tickTimes(2);
      const before = await snapshot();
      await failOn('simulation_runs', 'UPDATE');

      await expect(tick()).rejects.toThrow('injected failure');

      expect(await snapshot()).toEqual(before);
      await repair();
      await simulation().stop(ownerId, runId);
      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        x: 2,
        y: 0,
      });
    });

    it('gives up on a tick when the warehouse stays locked', async () => {
      const before = await snapshot();

      await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`
            SELECT id FROM warehouses WHERE id = ${world.warehouseId}::uuid FOR UPDATE
          `;
          await expect(tick()).rejects.toMatchObject({ status: 503 });
        },
        { timeout: 8000 },
      );

      expect(await snapshot()).toEqual(before);
    });
  });

  it('continues from the last committed tick after a crash', async () => {
    await startMap(['a......A'], { a: 'A' });
    await tickTimes(3);
    const crashedRun = { runId, warehouseId: world.warehouseId };

    await app.close();
    await boot();

    expect(await findRun()).toMatchObject({
      status: 'STOPPED',
      currentTick: 3n,
    });
    expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
      x: 3,
      y: 0,
    });
    expect(await tick(crashedRun)).toBe(false);

    await start();
    expect(await findPosition('a')).toEqual(at(3, 0));
    await tickTimes(4);
    expect(await findPosition('a')).toEqual(world.find('A'));
    expect(await findRun(crashedRun.runId)).toMatchObject({ currentTick: 3n });
  });

  it.each([1, 2, 3])(
    'saves exactly what the engine decides (seed %i)',
    async (seed) => {
      const random = createRandom(seed);
      const size = 8;
      const letters = ['a', 'b', 'c', 'd', 'e'];
      const rows = Array.from({ length: size }, (): string[] =>
        Array.from({ length: size }, () => (random(100) < 15 ? '#' : '.')),
      );
      const symbols = [...letters, 'A', 'B', 'C', 'D', 'E'];

      while (symbols.length > 0) {
        const row = rows[random(size)] ?? [];
        const x = random(size);

        if (row[x] === '.') {
          row[x] = symbols.pop() ?? '.';
        }
      }
      await startMap(
        rows.map((row) => row.join('')),
        { a: 'A', b: 'B', c: 'C', d: 'D', e: 'E' },
      );
      const blocked = rows.flatMap((row, y) =>
        row.flatMap((symbol, x) => (symbol === '#' ? [at(x, y)] : [])),
      );
      const engine = new EngineSimulation(
        new Grid(size, size, blocked),
        letters.map((letter) =>
          makeTraveller(
            world.robotId(letter),
            world.find(letter),
            world.find(letter.toUpperCase()),
            {
              assignedTick: 0,
              task: {
                id: world.taskIds.get(letter) ?? '',
                pickup: world.find(letter.toUpperCase()),
                dropoff: world.find(letter),
              },
            },
          ),
        ),
      );

      for (let count = 0; count < 60; count += 1) {
        await tick();
        engine.advance();

        for (const letter of letters) {
          const state = await findRuntime(letter);
          const robot = engine.get(world.robotId(letter));
          const { position, mode, waitReason, waitingSinceTick } = robot;
          expect(state).toMatchObject({
            ...position,
            phase: robot.phase,
            targetX: robot.target?.x ?? null,
            targetY: robot.target?.y ?? null,
            mode,
            waitReason,
            waitingSinceTick:
              waitingSinceTick === null ? null : BigInt(waitingSinceTick),
          });
          const activeRoutes = (await findRoutes(letter)).filter(
            ({ status }) => status === 'ACTIVE',
          );
          expect(activeRoutes.length).toBeLessThanOrEqual(1);

          for (const { steps, currentStep } of activeRoutes) {
            const cell = steps[currentStep];
            expect(cell && isSameCell(cell, position)).toBe(true);
          }
        }
      }
    },
    60_000,
  );
});
