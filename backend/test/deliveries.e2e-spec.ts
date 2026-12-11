import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Grid } from '../src/modules/simulation/engine/grid.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import { SimulationRunnerService } from '../src/modules/simulation/simulation-runner.service.js';
import { SimulationService } from '../src/modules/simulation/simulation.service.js';
import { TransportTasksService } from '../src/modules/transport-tasks/transport-tasks.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  at,
  createRandom,
  EngineSimulation,
  makeRobot,
} from './engine-fixture.js';
import {
  createMapWorld,
  createUser,
  startTestApp,
  type MapWorld,
  type TestApp,
} from './simulation-fixture.js';

describe('Deliveries with PostgreSQL', () => {
  const ownerEmail = 'deliveries-owner@example.com';
  const line = ['a.<...>', '.......'];
  const pickup = at(3, 0);
  const dropoff = at(5, 0);
  const lineTicks = 12;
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
      await tick();
    }
  };
  const start = async () => {
    runId = (
      await simulation().start(ownerId, world.warehouseId, {
        tickDurationMs: 50,
      })
    ).id;
  };
  const stop = () => simulation().stop(ownerId, runId);
  const createTask = async () => {
    const tasks = app.get(TransportTasksService);

    return (await tasks.create(ownerId, world.warehouseId, world.platforms)).id;
  };
  const openMap = async (rows: readonly string[]) => {
    world = await createMapWorld(prisma, ownerId, rows);
  };
  const boot = async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
  };
  const findTask = (id: string) =>
    prisma.transportTask.findUniqueOrThrow({ where: { id } });
  const findRobot = (letter = 'a') =>
    prisma.robot.findUniqueOrThrow({ where: { id: world.robotId(letter) } });
  const stateOf = (letter: string) => ({
    simulationRunId_robotId: {
      simulationRunId: runId,
      robotId: world.robotId(letter),
    },
  });
  const findState = (letter = 'a') =>
    prisma.robotRuntimeState.findUniqueOrThrow({ where: stateOf(letter) });
  const findEvents = async (where: object = { simulationRunId: runId }) =>
    prisma.simulationEvent.findMany({ where, orderBy: { sequence: 'asc' } });
  const findRoutes = (letter = 'a') =>
    prisma.route.findMany({
      where: { simulationRunId: runId, robotId: world.robotId(letter) },
      orderBy: { createdTick: 'asc' },
    });
  const findAlerts = () =>
    prisma.alert.findMany({
      where: { simulationRun: { warehouseId: world.warehouseId } },
      orderBy: { createdAt: 'asc' },
    });
  const snapshot = async () => {
    const where = { warehouseId: world.warehouseId };
    const inRuns = { simulationRun: where };
    const orderBy = { id: 'asc' } as const;

    return {
      runs: await prisma.simulationRun.findMany({ where, orderBy }),
      tasks: await prisma.transportTask.findMany({ where, orderBy }),
      robots: await prisma.robot.findMany({ where, orderBy }),
      states: await prisma.robotRuntimeState.findMany({
        where: inRuns,
        orderBy,
      }),
      assignments: await prisma.taskAssignment.findMany({
        where: inRuns,
        orderBy,
      }),
      routes: await prisma.route.findMany({ where: inRuns, orderBy }),
      events: await findEvents(inRuns),
      alerts: await findAlerts(),
    };
  };

  beforeAll(async () => {
    await boot();
    ownerId = (await createUser(prisma, ownerEmail)).id;
  });

  beforeEach(() => openMap(line));

  afterEach(async () => {
    await prisma.$executeRaw`DROP FUNCTION IF EXISTS fail_delivery CASCADE`;
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  describe('of one robot', () => {
    it('goes through every phase and saves each of them', async () => {
      const taskId = await createTask();
      const robotId = world.robotId('a');
      await start();
      const history: unknown[] = [];

      for (let count = 0; count < 12; count += 1) {
        await tick();
        const { x, y, phase, targetX } = await findState();
        const { status, assignedRobotId } = await findTask(taskId);
        const { carriedTaskId } = await findRobot();
        history.push([
          `${String(x)},${String(y)}`,
          phase,
          targetX,
          status,
          assignedRobotId === robotId,
          carriedTaskId === taskId,
        ]);
      }

      expect(history).toEqual([
        ['1,0', 'TO_PICKUP', 3, 'IN_PROGRESS', true, false],
        ['1,1', 'TO_PICKUP', 3, 'IN_PROGRESS', true, false],
        ['2,1', 'TO_PICKUP', 3, 'IN_PROGRESS', true, false],
        ['3,1', 'TO_PICKUP', 3, 'IN_PROGRESS', true, false],
        ['3,0', 'LOADING', 3, 'IN_PROGRESS', true, false],
        ['3,0', 'TO_DROPOFF', 5, 'IN_PROGRESS', true, true],
        ['4,0', 'TO_DROPOFF', 5, 'IN_PROGRESS', true, true],
        ['5,0', 'UNLOADING', 5, 'IN_PROGRESS', true, true],
        ['5,0', 'IDLE', null, 'COMPLETED', false, false],
        ['5,0', 'IDLE', null, 'COMPLETED', false, false],
        ['5,0', 'IDLE', null, 'COMPLETED', false, false],
        ['5,0', 'IDLE', null, 'COMPLETED', false, false],
      ]);
    });

    it('records every event once and in order', async () => {
      const taskId = await createTask();
      await start();

      await tickTimes(lineTicks);

      const events = await findEvents();
      const subject = { robotId: world.robotId('a'), taskId };
      expect(events[0]).toMatchObject({ eventType: 'SIMULATION_STARTED' });
      expect(
        events.slice(1).map((event) => ({
          ...subject,
          tick: Number(event.tick),
          eventType: event.eventType,
          payload: event.payload,
          robotId: event.robotId,
          taskId: event.taskId,
        })),
      ).toEqual(
        [
          [1, 'TASK_ASSIGNED', null],
          [1, 'ROBOT_PHASE_CHANGED', { from: 'IDLE', to: 'TO_PICKUP' }],
          [5, 'ROBOT_PHASE_CHANGED', { from: 'TO_PICKUP', to: 'LOADING' }],
          [6, 'ROBOT_LOADED', { position: pickup }],
          [6, 'ROBOT_PHASE_CHANGED', { from: 'LOADING', to: 'TO_DROPOFF' }],
          [8, 'ROBOT_PHASE_CHANGED', { from: 'TO_DROPOFF', to: 'UNLOADING' }],
          [9, 'ROBOT_UNLOADED', { position: dropoff }],
          [9, 'TASK_COMPLETED', null],
          [9, 'ROBOT_PHASE_CHANGED', { from: 'UNLOADING', to: 'IDLE' }],
        ].map(([eventTick, eventType, payload]) => ({
          ...subject,
          tick: eventTick,
          eventType,
          payload,
        })),
      );
    });

    it('closes the assignment and links routes to it', async () => {
      const taskId = await createTask();
      await start();
      await tickTimes(lineTicks);

      const assignments = await prisma.taskAssignment.findMany({
        where: { taskId },
      });
      expect(assignments).toMatchObject([
        {
          simulationRunId: runId,
          robotId: world.robotId('a'),
          status: 'COMPLETED',
          assignedTick: 1n,
          finishedAt: expect.any(Date) as Date,
        },
      ]);
      expect(await findRoutes()).toMatchObject([
        { status: 'COMPLETED', assignmentId: assignments[0]?.id },
        { status: 'COMPLETED', assignmentId: assignments[0]?.id },
      ]);
      const task = await findTask(taskId);
      expect(task).toMatchObject({ ...world.platforms, errorReason: null });
      expect(task.completedAt).toEqual(assignments[0]?.finishedAt);
    });

    it('does not move or load while paused', async () => {
      await createTask();
      await start();
      await tickTimes(5);
      await simulation().pause(ownerId, runId);
      const before = await snapshot();

      await tickTimes(3);
      expect(await snapshot()).toEqual(before);

      await simulation().resume(ownerId, runId);
      await tick();
      expect(await findState()).toMatchObject({ phase: 'TO_DROPOFF' });
    });

    it('starts a task that is created while running', async () => {
      await start();
      await tickTimes(2);

      const taskId = await createTask();
      expect(await findTask(taskId)).toMatchObject({ status: 'QUEUED' });
      await tick();

      expect(await findTask(taskId)).toMatchObject({ status: 'IN_PROGRESS' });
    });

    it('delivers an old task without platforms', async () => {
      const { id } = await prisma.transportTask.create({
        data: {
          warehouseId: world.warehouseId,
          pickupX: 1,
          pickupY: 0,
          dropoffX: 3,
          dropoffY: 1,
        },
      });
      await start();

      await tickTimes(lineTicks);

      expect(await findTask(id)).toMatchObject({
        status: 'COMPLETED',
        pickupPlatformId: null,
        dropoffPlatformId: null,
      });
    });
  });

  describe('of a queue', () => {
    it('serves tasks from the oldest, each by the nearest robot', async () => {
      await openMap(['a.<...>', '......b']);
      const first = await createTask();
      const second = await createTask();
      const third = await createTask();
      await start();

      await tick();

      expect(await findTask(first)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: world.robotId('b'),
      });
      expect(await findTask(second)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: world.robotId('a'),
      });
      expect(await findTask(third)).toMatchObject({
        status: 'QUEUED',
        assignedRobotId: null,
      });
    });

    it('finishes every task', async () => {
      await openMap(['a.<...>', '......b']);
      const ids = [];

      for (let count = 0; count < 6; count += 1) {
        ids.push(await createTask());
      }
      await start();
      await tickTimes(120);

      for (const id of ids) {
        expect(await findTask(id)).toMatchObject({ status: 'COMPLETED' });
      }
      const events = await findEvents();

      for (const type of ['ROBOT_LOADED', 'ROBOT_UNLOADED', 'TASK_COMPLETED']) {
        const taskIds = events
          .filter(({ eventType }) => eventType === type)
          .map(({ taskId }) => taskId);
        expect(taskIds.toSorted()).toEqual(ids.toSorted());
      }
    });

    it('never takes a task of another warehouse', async () => {
      const taskId = await createTask();
      await openMap(line);
      await start();

      await tickTimes(3);

      expect(await findTask(taskId)).toMatchObject({ status: 'QUEUED' });
      expect(await findState()).toMatchObject({ phase: 'IDLE' });
    });

    it('gives a task to one robot only when ticks and requests race', async () => {
      await openMap(['a.<...>', '......b']);
      await start();

      const results = await Promise.all([
        tick(),
        createTask(),
        tick(),
        createTask(),
        tick(),
      ]);
      await tick();

      const taskIds = results.filter((result) => typeof result === 'string');
      const assignments = await prisma.taskAssignment.findMany({
        where: { simulationRunId: runId },
      });
      expect(assignments.map(({ taskId }) => taskId).sort()).toEqual(
        taskIds.sort(),
      );
      expect(new Set(assignments.map(({ robotId }) => robotId)).size).toBe(2);
    });
  });

  describe('that is interrupted', () => {
    const cases = Array.from({ length: 9 }, (_, index) => index);

    const expectDelivered = async (taskId: string) => {
      expect(await findTask(taskId)).toMatchObject({
        status: 'COMPLETED',
        assignedRobotId: null,
      });
      expect(await findRobot()).toMatchObject({ carriedTaskId: null });
      const events = await findEvents({ taskId });

      for (const type of ['ROBOT_LOADED', 'ROBOT_UNLOADED', 'TASK_COMPLETED']) {
        expect(
          events.filter(({ eventType }) => eventType === type),
        ).toHaveLength(1);
      }
    };

    it.each(cases)(
      'continues after a stop at tick %i without loading twice',
      async (stopTick) => {
        const taskId = await createTask();
        await start();
        await tickTimes(stopTick);
        const before = await findRobot();
        const task = await findTask(taskId);
        const { x, y } = await findState();

        await stop();

        expect(await findRobot()).toMatchObject({
          x,
          y,
          carriedTaskId: before.carriedTaskId,
        });
        expect(await findTask(taskId)).toEqual(task);

        await start();
        await tickTimes(lineTicks);
        await expectDelivered(taskId);
      },
    );

    it.each([2, 5, 6, 8])(
      'continues after a crash at tick %i',
      async (crashTick) => {
        const taskId = await createTask();
        await start();
        await tickTimes(crashTick);
        const { carriedTaskId } = await findRobot();

        await app.close();
        await boot();

        expect(await findRobot()).toMatchObject({ carriedTaskId });
        await start();
        await tickTimes(lineTicks);
        await expectDelivered(taskId);
      },
    );

    it('does not rewrite the robots of an earlier run', async () => {
      await createTask();
      await start();
      await tickTimes(2);
      await stop();
      const oldStates = await prisma.robotRuntimeState.findMany({
        where: { simulationRunId: runId },
      });
      const oldRunId = runId;

      await start();
      await tickTimes(lineTicks);

      expect(
        await prisma.robotRuntimeState.findMany({
          where: { simulationRunId: oldRunId },
        }),
      ).toEqual(oldStates);
    });

    it('survives a stop after every single tick', async () => {
      const taskId = await createTask();

      for (let count = 0; count < 14; count += 1) {
        await start();
        await tick();
        await tick();
        await stop();
      }

      await expectDelivered(taskId);
    });

    it.each([
      [1, 'transport_tasks', 'UPDATE'],
      [1, 'task_assignments', 'INSERT'],
      [1, 'simulation_events', 'INSERT'],
      [5, 'robot_runtime_states', 'UPDATE'],
      [6, 'robots', 'UPDATE'],
      [6, 'simulation_events', 'INSERT'],
      [9, 'robots', 'UPDATE'],
      [9, 'transport_tasks', 'UPDATE'],
      [9, 'task_assignments', 'UPDATE'],
      [9, 'alerts', 'UPDATE'],
      [9, 'simulation_runs', 'UPDATE'],
    ])(
      'leaves nothing of tick %i behind when %s fails to %s',
      async (failingTick, table, operation) => {
        const taskId = await createTask();
        await start();
        await tickTimes(failingTick - 1);
        const before = await snapshot();
        await prisma.$executeRawUnsafe(`
          CREATE FUNCTION fail_delivery() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
        `);
        await prisma.$executeRawUnsafe(`
          CREATE TRIGGER fail_delivery AFTER ${operation} ON ${table}
          FOR EACH STATEMENT EXECUTE FUNCTION fail_delivery()
        `);

        await expect(tick()).rejects.toThrow('injected failure');
        expect(await snapshot()).toEqual(before);

        await prisma.$executeRaw`DROP FUNCTION fail_delivery CASCADE`;
        await tickTimes(lineTicks);
        await expectDelivered(taskId);
      },
    );
  });

  describe('whose way is cut off while the robot carries cargo', () => {
    const rows = ['<.....>', '.......', 'a......'];
    let taskId: string;
    let walls: string[];

    const buildWall = async () => {
      walls = [];

      for (const y of [0, 1, 2]) {
        const { id } = await prisma.obstacle.create({
          data: { warehouseId: world.warehouseId, x: 3, y },
        });
        walls.push(id);
      }
    };

    beforeEach(async () => {
      await openMap(rows);
      taskId = await createTask();
      await start();
      await tickTimes(5);
      await stop();
      expect(await findRobot()).toMatchObject({ carriedTaskId: taskId });
      await buildWall();
      await start();
    });

    const expectKept = async () => {
      expect(await findRobot()).toMatchObject({ carriedTaskId: taskId });
      expect(await findTask(taskId)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: world.robotId('a'),
        errorReason: null,
        completedAt: null,
      });
    };

    it('keeps the cargo and the task and reports it once', async () => {
      await tickTimes(60);

      await expectKept();
      expect(await findState()).toMatchObject({
        phase: 'TO_DROPOFF',
        mode: 'WAITING',
        waitReason: 'NO_PATH',
      });
      expect(
        await prisma.taskAssignment.findMany({
          where: { simulationRunId: runId },
        }),
      ).toMatchObject([{ taskId, status: 'ACTIVE' }]);
      expect(await findAlerts()).toMatchObject([
        {
          simulationRunId: runId,
          robotId: world.robotId('a'),
          taskId,
          category: 'UNREACHABLE_TARGET',
          severity: 'CRITICAL',
          status: 'OPEN',
        },
      ]);
    });

    it('keeps them through stops, starts and crashes', async () => {
      await tickTimes(3);
      await stop();
      await expectKept();
      await start();
      await tickTimes(3);
      await app.close();
      await boot();

      await expectKept();
    });

    it('delivers as soon as the way is open again', async () => {
      await tickTimes(3);
      await stop();
      await prisma.obstacle.deleteMany({ where: { id: { in: walls } } });
      await start();

      await tickTimes(lineTicks);

      expect(await findTask(taskId)).toMatchObject({ status: 'COMPLETED' });
      expect(await findRobot()).toMatchObject({ carriedTaskId: null });
      expect(await findAlerts()).toMatchObject([{ status: 'RESOLVED' }]);
    });
  });

  describe('of robots in each other’s way', () => {
    const corridor = ['##.##', 'ab..A'];

    const openCorridor = async (assigned: Record<string, number>) => {
      world = await createMapWorld(prisma, ownerId, corridor, {
        a: 'A',
        b: 'a',
      });
      await start();

      for (const [letter, assignedTick] of Object.entries(assigned)) {
        await prisma.taskAssignment.updateMany({
          where: { simulationRunId: runId, robotId: world.robotId(letter) },
          data: { assignedTick },
        });
      }
    };

    it('saves the step aside, the hold and the way back', async () => {
      await openCorridor({ a: 0, b: 1 });
      const { tasks } = await snapshot();

      await tickTimes(4);
      expect(await findState('b')).toMatchObject({
        x: 2,
        y: 1,
        phase: 'TO_PICKUP',
        targetX: 0,
        targetY: 1,
      });
      expect(await findRoutes('b')).toMatchObject([
        { status: 'REPLACED' },
        {
          status: 'ACTIVE',
          assignmentId: null,
          targetX: 2,
          targetY: 0,
          currentStep: 1,
        },
      ]);

      await tickTimes(2);
      expect(await findState('b')).toMatchObject({
        x: 2,
        y: 0,
        targetX: 0,
        targetY: 1,
        mode: 'WAITING',
        waitReason: 'LOWER_PRIORITY',
      });
      expect((await snapshot()).tasks).toEqual(tasks);

      await tickTimes(12);
      expect((await findRoutes('b'))[2]).toMatchObject({
        status: 'COMPLETED',
        assignmentId: expect.any(String) as string,
        targetX: 0,
        targetY: 1,
      });
    });

    it('starts over cleanly after a stop in the middle', async () => {
      await openCorridor({ a: 0, b: 1 });
      await tickTimes(5);
      await stop();

      expect(await findRobot('b')).toMatchObject({ x: 2, y: 0 });
      expect(
        (await findRoutes('b')).every(({ status }) => status === 'REPLACED'),
      ).toBe(true);
      await start();
      await tick();

      expect(await findRoutes('b')).toMatchObject([
        { status: 'ACTIVE', targetX: 0, targetY: 1 },
      ]);
    });

    it('moves an idle robot off the dropoff without giving it a task', async () => {
      await openMap(['.<..i>.', '..a....']);
      const taskId = await createTask();
      await start();

      await tickTimes(15);

      expect(await findTask(taskId)).toMatchObject({ status: 'COMPLETED' });
      expect(await findState('a')).toMatchObject({ x: 4, y: 0, phase: 'IDLE' });
      expect(await findState('i')).toMatchObject({
        x: 4,
        y: 1,
        phase: 'IDLE',
        targetX: null,
        mode: 'ACTIVE',
      });
      expect(await findRoutes('i')).toMatchObject([
        { status: 'COMPLETED', assignmentId: null, targetX: 4, targetY: 1 },
      ]);
      expect(
        await prisma.taskAssignment.count({
          where: { simulationRunId: runId, robotId: world.robotId('i') },
        }),
      ).toBe(0);
    });

    it('keeps an alert open while the robot only steps aside', async () => {
      await openCorridor({ a: 0, b: 1 });
      await tickTimes(3);
      await prisma.alert.create({
        data: {
          simulationRunId: runId,
          robotId: world.robotId('b'),
          category: 'DEADLOCK',
          severity: 'CRITICAL',
          message: 'test',
          createdTick: 3,
        },
      });

      await tick();
      expect(await findState('b')).toMatchObject({ x: 2, mode: 'ACTIVE' });
      expect(await findAlerts()).toMatchObject([{ status: 'OPEN' }]);

      await tickTimes(12);
      expect((await findAlerts())[0]).toMatchObject({ status: 'RESOLVED' });
    });

    it.each([
      ['UNREACHABLE_TARGET', 1],
      ['STARVATION', 2],
    ] as const)(
      'does not repeat an alert that is open (%s)',
      async (category, count) => {
        world = await createMapWorld(prisma, ownerId, ['a.#A'], { a: 'A' });
        await start();
        await prisma.alert.create({
          data: {
            simulationRunId: runId,
            robotId: world.robotId('a'),
            category,
            severity: 'CRITICAL',
            message: 'test',
            createdTick: 0,
          },
        });

        await tickTimes(3);

        expect(await findAlerts()).toHaveLength(count);
      },
    );

    it('forgets what an idle robot was doing when it gets a task', async () => {
      await openMap(['.<...>', 'a.....']);
      await start();
      await prisma.robotRuntimeState.update({
        where: stateOf('a'),
        data: {
          x: 2,
          y: 0,
          mode: 'WAITING',
          waitReason: 'CELL_OCCUPIED',
          waitingSinceTick: 0,
        },
      });
      await prisma.route.create({
        data: {
          simulationRunId: runId,
          robotId: world.robotId('a'),
          targetX: 0,
          targetY: 1,
          algorithm: 'BFS',
          createdTick: 0,
          steps: {
            create: [
              { stepNumber: 0, x: 2, y: 0 },
              { stepNumber: 1, x: 2, y: 1 },
            ],
          },
        },
      });
      await createTask();

      await tick();

      expect(await findState()).toMatchObject({
        x: 2,
        y: 0,
        phase: 'LOADING',
        mode: 'ACTIVE',
        waitReason: null,
        waitingSinceTick: null,
      });
      expect(await findRoutes()).toMatchObject([{ status: 'REPLACED' }]);
    });

    it('closes only the alerts of the finished task', async () => {
      await openMap(['a.<...>', '......b']);
      const taskIds = [await createTask(), await createTask()];
      await start();
      await tick();
      await prisma.robotRuntimeState.update({
        where: stateOf('a'),
        data: { mode: 'FAULTY' },
      });
      await prisma.alert.createMany({
        data: taskIds.map((taskId) => ({
          simulationRunId: runId,
          taskId,
          category: 'STARVATION',
          severity: 'WARNING',
          message: 'test',
          createdTick: 1,
        })),
      });

      await tickTimes(15);

      const alerts = await prisma.alert.findMany({
        where: { simulationRunId: runId, message: 'test' },
      });
      const statusOf = (taskId?: string) =>
        alerts.find((alert) => alert.taskId === taskId)?.status;
      expect(await findTask(taskIds[0] ?? '')).toMatchObject({
        status: 'COMPLETED',
      });
      expect(taskIds.map(statusOf)).toEqual(['RESOLVED', 'OPEN']);
    });

    it('opens one alert per problem and closes them with the delivery', async () => {
      await openMap(['a.<...>', '.......']);
      const taskId = await createTask();
      await start();
      await tickTimes(2);
      await prisma.taskAssignment.updateMany({
        where: { simulationRunId: runId },
        data: { assignedTick: 0 },
      });
      await prisma.robotRuntimeState.update({
        where: stateOf('a'),
        data: { mode: 'FAULTY' },
      });
      await tickTimes(230);
      expect(await findAlerts()).toMatchObject([
        {
          robotId: null,
          taskId,
          category: 'STARVATION',
          status: 'OPEN',
          createdTick: 200n,
          message: 'Робот «a» слишком долго выполняет задание.',
        },
      ]);

      await prisma.robotRuntimeState.update({
        where: stateOf('a'),
        data: { mode: 'ACTIVE' },
      });
      await tickTimes(lineTicks);

      expect(await findAlerts()).toMatchObject([
        { taskId, status: 'RESOLVED', resolvedAt: expect.any(Date) as Date },
      ]);
    });
  });

  it.each([1, 2, 3])(
    'saves exactly what the engine decides in a crowd (seed %i)',
    async (seed) => {
      const random = createRandom(seed);
      const letters = ['a', 'b', 'c', 'd'];
      const rows = ['##<##.', 'a..b..', '##.#.#', 'c..d..', '.##.##', '.##>.#'];
      await openMap(rows);
      const blocked = rows.flatMap((row, y) =>
        row
          .split('')
          .flatMap((symbol, x) => ('#<>'.includes(symbol) ? [at(x, y)] : [])),
      );
      const engine = new EngineSimulation(
        new Grid(6, 6, blocked),
        letters.map((letter) =>
          makeRobot(world.robotId(letter), world.find(letter)),
        ),
      );
      await start();

      for (let count = 0; count < 90; count += 1) {
        if (random(100) < 15) {
          const { id, pickupX, pickupY, dropoffX, dropoffY } = await findTask(
            await createTask(),
          );
          engine.addTask({
            id,
            pickup: at(pickupX, pickupY),
            dropoff: at(dropoffX, dropoffY),
          });
        }
        await tick();
        engine.advance();

        for (const letter of letters) {
          const robot = engine.get(world.robotId(letter));
          expect(await findState(letter)).toMatchObject({
            ...robot.position,
            phase: robot.phase,
            targetX: robot.target?.x ?? null,
            targetY: robot.target?.y ?? null,
            mode: robot.mode,
            waitReason: robot.waitReason,
          });
        }
      }
      expect(
        await prisma.transportTask.count({
          where: { warehouseId: world.warehouseId, status: 'COMPLETED' },
        }),
      ).toBeGreaterThan(3);
    },
    60_000,
  );

  it('runs on its own once the simulation is started', async () => {
    await app.close();
    app = await startTestApp({ isTicking: true });
    prisma = app.get(PrismaService);
    expect(app.get(SimulationRunnerService)).toBeInstanceOf(
      SimulationRunnerService,
    );
    const first = await createTask();
    await start();
    const second = await createTask();

    await vi.waitFor(
      async () => {
        expect(await findTask(first)).toMatchObject({ status: 'COMPLETED' });
        expect(await findTask(second)).toMatchObject({ status: 'COMPLETED' });
      },
      { timeout: 8000, interval: 100 },
    );
    await stop();
  });
});
