import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { apiErrorSchema } from '../src/common/api-error.schema.js';
import { simulationRunsResponseSchema } from '../src/modules/simulation/simulation.schemas.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  assignTask,
  commandRun,
  createUser,
  createWorld,
  driveRobot,
  findEvents,
  findRobot,
  findState,
  injectEventFailure,
  login,
  queueOnWarehouse,
  removeEventFailure,
  requestCommand,
  requestStart,
  startRun,
  startTestApp,
  type RunCommand,
  type Session,
  type TestApp,
  type World,
} from './simulation-fixture.js';

type Status = 'RUNNING' | 'PAUSED' | 'STOPPED';
type Endpoint = readonly ['get' | 'post', 'warehouse' | 'run', string];

describe('Simulation API with PostgreSQL', () => {
  const ownerEmail = 'simulation-owner@example.com';
  const otherEmail = 'simulation-other@example.com';
  let app: TestApp | undefined;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: World;

  const statusesOf = (responses: readonly request.Response[]) =>
    responses.map(({ status }) => status);
  const sortedStatusesOf = (responses: readonly request.Response[]) =>
    statusesOf(responses).sort((a, b) => a - b);
  const findRuns = (warehouseId = world.warehouseId) =>
    prisma.simulationRun.findMany({
      where: { warehouseId },
      orderBy: { startedAt: 'asc' },
    });
  const findRun = (id: string) =>
    prisma.simulationRun.findUniqueOrThrow({ where: { id } });
  const findEventTypes = async (runId: string) =>
    (await findEvents(prisma, runId)).map(({ eventType }) => eventType);
  const findAssignments = (simulationRunId: string) =>
    prisma.taskAssignment.findMany({ where: { simulationRunId } });
  const createRoute = (simulationRunId: string) =>
    prisma.route.create({
      data: {
        simulationRunId,
        robotId: world.robotId,
        targetX: 15,
        targetY: 16,
        algorithm: 'BFS',
        createdTick: 0,
      },
    });
  const startWithStatus = async (status: Status) => {
    const run = await startRun(owner, world.warehouseId);

    if (status !== 'RUNNING') {
      await commandRun(owner, run.id, status === 'PAUSED' ? 'pause' : 'stop');
    }

    return run;
  };
  const withEventFailure = async (
    eventType: string,
    work: () => Promise<void>,
  ) => {
    await injectEventFailure(prisma, `NEW."eventType" = '${eventType}'`);
    try {
      await work();
    } finally {
      await removeEventFailure(prisma);
    }
  };

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    await createUser(prisma, otherEmail);
    owner = await login(app, ownerEmail);
    other = await login(app, otherEmail);
  });

  beforeEach(async () => {
    world = await createWorld(prisma, ownerId);
  });

  afterEach(async () => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app?.close();
  });

  describe('start', () => {
    it('creates a running simulation at tick zero', async () => {
      const response = await requestStart(owner, world.warehouseId).expect(201);

      const [run] = await findRuns();
      expect(response.body).toEqual({
        id: run?.id,
        warehouseId: world.warehouseId,
        status: 'RUNNING',
        tickDurationMs: 500,
        currentTick: 0,
        startedAt: run?.startedAt.toISOString(),
        endedAt: null,
      });
      expect(await findEvents(prisma, run?.id ?? '')).toEqual([
        { eventType: 'SIMULATION_STARTED', tick: 0n, payload: null },
      ]);
    });

    it.each([50, 5000])('accepts a tick of %i ms', async (tickDurationMs) => {
      const response = await requestStart(owner, world.warehouseId, {
        tickDurationMs,
      }).expect(201);

      expect(response.body).toMatchObject({ tickDurationMs });
    });

    it('places every robot at its saved position', async () => {
      const run = await startRun(owner, world.warehouseId);

      const idle = { phase: 'IDLE', targetX: null, targetY: null };
      expect(await findState(prisma, run.id, world.robotId)).toEqual({
        x: 5,
        y: 6,
        ...idle,
      });
      expect(await findState(prisma, run.id, world.secondRobotId)).toEqual({
        x: 5,
        y: 4,
        ...idle,
      });
      expect(
        await prisma.robotRuntimeState.count({
          where: { simulationRunId: run.id },
        }),
      ).toBe(2);
      expect(await findAssignments(run.id)).toEqual([]);
    });

    it.each([
      ['to the pickup without cargo', false, 'TO_PICKUP', 2, 3],
      ['to the dropoff with cargo', true, 'TO_DROPOFF', 15, 16],
    ] as const)(
      'continues an unfinished task %s',
      async (_name, loaded, phase, targetX, targetY) => {
        const task = await assignTask(prisma, world, { loaded });

        const run = await startRun(owner, world.warehouseId);

        expect(await findState(prisma, run.id, world.robotId)).toEqual({
          x: 5,
          y: 6,
          phase,
          targetX,
          targetY,
        });
        expect(await findAssignments(run.id)).toMatchObject([
          {
            taskId: task.id,
            robotId: world.robotId,
            status: 'ACTIVE',
            assignedTick: 0n,
            finishedAt: null,
          },
        ]);
        expect(await findRobot(prisma, world.robotId)).toEqual({
          x: 5,
          y: 6,
          carriedTaskId: loaded ? task.id : null,
        });
      },
    );

    it('leaves queued tasks in the queue', async () => {
      const task = await prisma.transportTask.create({
        data: {
          warehouseId: world.warehouseId,
          pickupX: 1,
          pickupY: 1,
          dropoffX: 2,
          dropoffY: 2,
        },
      });

      const run = await startRun(owner, world.warehouseId);

      expect(await findAssignments(run.id)).toEqual([]);
      expect(
        await prisma.transportTask.findUnique({ where: { id: task.id } }),
      ).toMatchObject({ status: 'QUEUED', assignedRobotId: null });
    });

    it.each(['RUNNING', 'PAUSED'] as const)(
      'is rejected while another simulation is %s',
      async (status) => {
        const run = await startWithStatus(status);

        await requestStart(owner, world.warehouseId).expect(409, {
          statusCode: 409,
          message: 'На складе уже есть активная симуляция.',
        });
        expect(await findRuns()).toMatchObject([{ id: run.id, status }]);
      },
    );

    it('lets exactly one of several concurrent requests win', async () => {
      const responses = await Promise.all(
        Array.from({ length: 5 }, () => requestStart(owner, world.warehouseId)),
      );

      expect(sortedStatusesOf(responses)).toEqual([201, 409, 409, 409, 409]);
      expect(await findRuns()).toHaveLength(1);
    });

    it('runs several warehouses independently', async () => {
      const second = await createWorld(prisma, ownerId, 'Second warehouse');
      const first = await startRun(owner, world.warehouseId);
      const parallel = await startRun(owner, second.warehouseId);

      await commandRun(owner, first.id, 'stop');

      expect(await findRun(parallel.id)).toMatchObject({ status: 'RUNNING' });
    });

    describe('in an unusable warehouse', () => {
      const expectRejected = async (message: string) => {
        await requestStart(owner, world.warehouseId).expect(422, {
          statusCode: 422,
          message,
        });
        expect(await findRuns()).toEqual([]);
      };
      const createObstacle = (x: number, y: number) =>
        prisma.obstacle.create({
          data: { warehouseId: world.warehouseId, x, y },
        });

      it('is rejected without robots', async () => {
        await prisma.robot.deleteMany({
          where: { warehouseId: world.warehouseId },
        });

        await expectRejected('На складе нет роботов.');
      });

      it('is rejected when a robot shares a cell with an obstacle', async () => {
        await createObstacle(5, 6);

        await expectRejected('Робот «R-1» стоит в недопустимой клетке (5, 6).');
      });

      it('is rejected when an obstacle covers the next target', async () => {
        await assignTask(prisma, world, { loaded: false });
        await createObstacle(2, 3);

        await expectRejected(
          'Робот «R-1» не может продолжить задание: клетка (2, 3) недоступна.',
        );
      });

      it('ignores a covered pickup when the cargo is already loaded', async () => {
        await assignTask(prisma, world, { loaded: true });
        await createObstacle(2, 3);

        await requestStart(owner, world.warehouseId).expect(201);
      });
    });

    it('leaves nothing behind when its transaction fails', async () => {
      await assignTask(prisma, world, { loaded: true });

      await withEventFailure('SIMULATION_STARTED', async () => {
        await requestStart(owner, world.warehouseId).expect(500, {
          statusCode: 500,
          message: 'Internal server error',
        });
      });

      const where = { robotId: world.robotId };
      expect(await findRuns()).toEqual([]);
      expect(await prisma.robotRuntimeState.count({ where })).toBe(0);
      expect(await prisma.taskAssignment.count({ where })).toBe(0);
      await requestStart(owner, world.warehouseId).expect(201);
    });

    it('reports a warehouse locked for too long as 503', async () => {
      await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`
            SELECT id FROM warehouses WHERE id = ${world.warehouseId}::uuid FOR UPDATE
          `;
          await requestStart(owner, world.warehouseId).expect(503, {
            statusCode: 503,
            message: 'Service unavailable',
          });
        },
        { timeout: 8000 },
      );

      expect(await findRuns()).toEqual([]);
    });
  });

  describe('transitions', () => {
    it.each([
      ['RUNNING', 'pause', 'PAUSED', 'SIMULATION_PAUSED'],
      ['PAUSED', 'resume', 'RUNNING', 'SIMULATION_RESUMED'],
      ['RUNNING', 'stop', 'STOPPED', 'SIMULATION_STOPPED'],
      ['PAUSED', 'stop', 'STOPPED', 'SIMULATION_STOPPED'],
    ] as const)(
      'a %s simulation accepts %s and becomes %s',
      async (status, command, next, eventType) => {
        const { id } = await startWithStatus(status);

        const response = await requestCommand(owner, id, command).expect(200);

        const run = await findRun(id);
        expect(run.status).toBe(next);
        expect(response.body).toEqual({
          id,
          warehouseId: world.warehouseId,
          status: next,
          tickDurationMs: 500,
          currentTick: 0,
          startedAt: run.startedAt.toISOString(),
          endedAt: run.endedAt?.toISOString() ?? null,
        });
        expect(run.endedAt !== null).toBe(next === 'STOPPED');
        expect((await findEventTypes(id)).at(-1)).toBe(eventType);
      },
    );

    it.each([
      [
        'RUNNING',
        'resume',
        'Продолжить можно только приостановленную симуляцию.',
      ],
      ['PAUSED', 'pause', 'Приостановить можно только запущенную симуляцию.'],
      ['STOPPED', 'pause', 'Приостановить можно только запущенную симуляцию.'],
      [
        'STOPPED',
        'resume',
        'Продолжить можно только приостановленную симуляцию.',
      ],
      ['STOPPED', 'stop', 'Симуляция уже остановлена.'],
    ] as const)(
      'a %s simulation rejects %s unchanged',
      async (status, command, message) => {
        const { id } = await startWithStatus(status);
        const before = await findRun(id);
        const eventsBefore = await findEvents(prisma, id);

        await requestCommand(owner, id, command).expect(409, {
          statusCode: 409,
          message,
        });

        expect(await findRun(id)).toEqual(before);
        expect(await findEvents(prisma, id)).toEqual(eventsBefore);
      },
    );

    it('keeps the tick and robots through pause and resume', async () => {
      await assignTask(prisma, world, { loaded: true });
      const { id } = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, id, world.robotId, 12, 13);
      await prisma.simulationRun.update({
        where: { id },
        data: { currentTick: 7 },
      });
      const where = { simulationRunId: id };
      const statesBefore = await prisma.robotRuntimeState.findMany({ where });
      const assignmentsBefore = await findAssignments(id);

      expect(await commandRun(owner, id, 'pause')).toMatchObject({
        currentTick: 7,
      });
      expect(await commandRun(owner, id, 'resume')).toMatchObject({
        currentTick: 7,
        status: 'RUNNING',
      });

      expect(await prisma.robotRuntimeState.findMany({ where })).toEqual(
        statesBefore,
      );
      expect(await findAssignments(id)).toEqual(assignmentsBefore);
      expect(await findEvents(prisma, id)).toMatchObject([
        { eventType: 'SIMULATION_STARTED', tick: 0n },
        { eventType: 'SIMULATION_PAUSED', tick: 7n },
        { eventType: 'SIMULATION_RESUMED', tick: 7n },
      ]);
    });

    it('pauses and resumes repeatedly', async () => {
      const { id } = await startRun(owner, world.warehouseId);

      for (const command of ['pause', 'resume', 'pause', 'resume'] as const) {
        await commandRun(owner, id, command);
      }

      expect(await findRun(id)).toMatchObject({ status: 'RUNNING' });
      expect(await findEventTypes(id)).toHaveLength(5);
    });
  });

  describe('stop', () => {
    it('saves positions and keeps the cargo and its task', async () => {
      const task = await assignTask(prisma, world, { loaded: true });
      const { id } = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, id, world.robotId, 12, 13);

      await commandRun(owner, id, 'stop');

      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 12,
        y: 13,
        carriedTaskId: task.id,
      });
      expect(await findRobot(prisma, world.secondRobotId)).toEqual({
        x: 5,
        y: 4,
        carriedTaskId: null,
      });
      expect(
        await prisma.transportTask.findUnique({ where: { id: task.id } }),
      ).toEqual(task);
    });

    it('ends only the assignments and routes of its own run', async () => {
      await assignTask(prisma, world, { loaded: false });
      const second = await createWorld(prisma, ownerId, 'Second warehouse');
      await assignTask(prisma, second, { loaded: false });
      const run = await startRun(owner, world.warehouseId);
      const parallel = await startRun(owner, second.warehouseId);
      const route = await createRoute(run.id);

      await commandRun(owner, run.id, 'stop');

      expect(await findAssignments(run.id)).toMatchObject([
        { status: 'CANCELLED', finishedAt: expect.any(Date) as Date },
      ]);
      expect(
        await prisma.route.findUnique({ where: { id: route.id } }),
      ).toMatchObject({ status: 'REPLACED' });
      expect(await findAssignments(parallel.id)).toMatchObject([
        { status: 'ACTIVE', finishedAt: null },
      ]);
    });

    it('saves robots that exchanged cells', async () => {
      const { id } = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, id, world.robotId, 1, 1);
      await driveRobot(prisma, id, world.secondRobotId, 5, 6);
      await driveRobot(prisma, id, world.robotId, 5, 4);

      await commandRun(owner, id, 'stop');

      expect(await findRobot(prisma, world.robotId)).toMatchObject({
        x: 5,
        y: 4,
      });
      expect(await findRobot(prisma, world.secondRobotId)).toMatchObject({
        x: 5,
        y: 6,
      });
    });

    it('changes nothing when its transaction fails', async () => {
      const task = await assignTask(prisma, world, { loaded: true });
      const { id } = await startRun(owner, world.warehouseId);
      const route = await createRoute(id);
      await driveRobot(prisma, id, world.robotId, 12, 13);

      await withEventFailure('SIMULATION_STOPPED', async () => {
        await requestCommand(owner, id, 'stop').expect(500, {
          statusCode: 500,
          message: 'Internal server error',
        });
      });

      expect(await findRun(id)).toMatchObject({
        status: 'RUNNING',
        endedAt: null,
      });
      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 5,
        y: 6,
        carriedTaskId: task.id,
      });
      expect(await findAssignments(id)).toMatchObject([{ status: 'ACTIVE' }]);
      expect(
        await prisma.route.findUnique({ where: { id: route.id } }),
      ).toMatchObject({ status: 'ACTIVE' });

      await commandRun(owner, id, 'stop');
      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 12,
        y: 13,
        carriedTaskId: task.id,
      });
    });

    it('does not move robots again when repeated', async () => {
      const { id } = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, id, world.robotId, 12, 13);
      await commandRun(owner, id, 'stop');
      await owner
        .send('patch', `/warehouses/${world.warehouseId}/objects`, {
          changes: [
            {
              type: 'move',
              objectType: 'robot',
              objectId: world.robotId,
              x: 18,
              y: 1,
            },
          ],
        })
        .expect(204);

      await requestCommand(owner, id, 'stop').expect(409);

      expect(await findRobot(prisma, world.robotId)).toMatchObject({
        x: 18,
        y: 1,
      });
    });

    it('takes effect once when requested concurrently', async () => {
      const { id } = await startRun(owner, world.warehouseId);

      const responses = await Promise.all(
        Array.from({ length: 3 }, () => requestCommand(owner, id, 'stop')),
      );

      expect(sortedStatusesOf(responses)).toEqual([200, 409, 409]);
      expect(await findEventTypes(id)).toEqual([
        'SIMULATION_STARTED',
        'SIMULATION_STOPPED',
      ]);
    });

    it('wins against a concurrent pause in any order', async () => {
      const { id } = await startRun(owner, world.warehouseId);

      const [stop, pause] = await Promise.all([
        requestCommand(owner, id, 'stop'),
        requestCommand(owner, id, 'pause'),
      ]);

      expect(stop.status).toBe(200);
      expect([200, 409]).toContain(pause.status);
      expect(await findRun(id)).toMatchObject({ status: 'STOPPED' });
    });
  });

  describe('stop and start races', () => {
    it('rejects a start queued before the stop', async () => {
      const { id } = await startRun(owner, world.warehouseId);

      const responses = await queueOnWarehouse(prisma, world.warehouseId, [
        () => requestStart(owner, world.warehouseId),
        () => requestCommand(owner, id, 'stop'),
      ]);

      expect(statusesOf(responses)).toEqual([409, 200]);
      expect(await findRuns()).toMatchObject([{ id, status: 'STOPPED' }]);
    });

    it('accepts a start queued after the stop from the saved positions', async () => {
      const task = await assignTask(prisma, world, { loaded: true });
      const { id } = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, id, world.robotId, 12, 13);

      const responses = await queueOnWarehouse(prisma, world.warehouseId, [
        () => requestCommand(owner, id, 'stop'),
        () => requestStart(owner, world.warehouseId),
      ]);

      expect(statusesOf(responses)).toEqual([200, 201]);
      const { id: nextId } = responses[1]?.body as { id: string };
      expect(await findState(prisma, nextId, world.robotId)).toEqual({
        x: 12,
        y: 13,
        phase: 'TO_DROPOFF',
        targetX: 15,
        targetY: 16,
      });
      expect(await findRobot(prisma, world.robotId)).toMatchObject({
        carriedTaskId: task.id,
      });
    });

    it('never leaves two active runs after a burst of commands', async () => {
      const { id } = await startRun(owner, world.warehouseId);

      await Promise.all([
        requestCommand(owner, id, 'stop'),
        ...Array.from({ length: 4 }, () =>
          requestStart(owner, world.warehouseId),
        ),
      ]);

      expect(
        await prisma.simulationRun.count({
          where: {
            warehouseId: world.warehouseId,
            status: { not: 'STOPPED' },
          },
        }),
      ).toBeLessThanOrEqual(1);
      expect(await findRun(id)).toMatchObject({ status: 'STOPPED' });
    });

    it.each([
      ['a start', () => requestStart(owner, world.warehouseId)],
      ['a command', (runId: string) => requestCommand(owner, runId, 'pause')],
    ] as const)(
      'reports %s queued behind the warehouse deletion as missing',
      async (_name, send) => {
        const { id } = await startWithStatus('STOPPED');

        const responses = await queueOnWarehouse(prisma, world.warehouseId, [
          () => owner.send('delete', `/warehouses/${world.warehouseId}`),
          () => send(id),
        ]);

        expect(statusesOf(responses)).toEqual([204, 404]);
      },
    );
  });

  describe('restart', () => {
    it('continues with the cargo from the saved position in a new run', async () => {
      const task = await assignTask(prisma, world, { loaded: true });
      const first = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, first.id, world.robotId, 12, 13);
      await prisma.simulationRun.update({
        where: { id: first.id },
        data: { currentTick: 40 },
      });
      await commandRun(owner, first.id, 'stop');

      const second = await startRun(owner, world.warehouseId);

      expect(second.id).not.toBe(first.id);
      expect(second.currentTick).toBe(0);
      expect(await findState(prisma, second.id, world.robotId)).toEqual({
        x: 12,
        y: 13,
        phase: 'TO_DROPOFF',
        targetX: 15,
        targetY: 16,
      });
      expect(await findAssignments(first.id)).toMatchObject([
        { taskId: task.id, status: 'CANCELLED' },
      ]);
      expect(await findAssignments(second.id)).toMatchObject([
        { taskId: task.id, status: 'ACTIVE' },
      ]);
      expect(await findEventTypes(second.id)).toEqual(['SIMULATION_STARTED']);
      expect(await findRun(first.id)).toMatchObject({ currentTick: 40n });
    });

    it('keeps cargo and position through several cycles', async () => {
      const task = await assignTask(prisma, world, { loaded: true });

      for (const x of [11, 12, 13]) {
        const { id } = await startRun(owner, world.warehouseId);
        await driveRobot(prisma, id, world.robotId, x, 13);
        await commandRun(owner, id, 'stop');

        expect(await findRobot(prisma, world.robotId)).toEqual({
          x,
          y: 13,
          carriedTaskId: task.id,
        });
      }

      expect(await findRuns()).toHaveLength(3);
      expect(
        await prisma.taskAssignment.count({
          where: { taskId: task.id, status: 'CANCELLED' },
        }),
      ).toBe(3);
    });

    it('sends a robot stopped before its pickup back to the pickup', async () => {
      await assignTask(prisma, world, { loaded: false });
      const first = await startRun(owner, world.warehouseId);
      await driveRobot(prisma, first.id, world.robotId, 3, 3);
      await commandRun(owner, first.id, 'stop');

      const second = await startRun(owner, world.warehouseId);

      expect(await findState(prisma, second.id, world.robotId)).toEqual({
        x: 3,
        y: 3,
        phase: 'TO_PICKUP',
        targetX: 2,
        targetY: 3,
      });
    });

    it('uses the edited position of a robot', async () => {
      const first = await startRun(owner, world.warehouseId);
      await commandRun(owner, first.id, 'stop');
      await prisma.robot.update({
        where: { id: world.robotId },
        data: { x: 0, y: 19 },
      });

      const second = await startRun(owner, world.warehouseId);

      expect(await findState(prisma, second.id, world.robotId)).toMatchObject({
        x: 0,
        y: 19,
      });
    });
  });

  describe('reading', () => {
    const activePath = () =>
      `/warehouses/${world.warehouseId}/simulation-runs/active`;

    it.each(['RUNNING', 'PAUSED'] as const)(
      'returns a %s simulation as active',
      async (status) => {
        const { id } = await startWithStatus(status);

        const response = await owner.get(activePath()).expect(200);

        expect(response.body).toMatchObject({ id, status, endedAt: null });
      },
    );

    it('has no active simulation before the start and after the stop', async () => {
      const missing = {
        statusCode: 404,
        message: 'Склад не найден или на нём нет активной симуляции.',
      };
      await owner.get(activePath()).expect(404, missing);

      await startWithStatus('STOPPED');

      await owner.get(activePath()).expect(404, missing);
    });

    it('does not report the active simulation of another warehouse', async () => {
      const second = await createWorld(prisma, ownerId, 'Second warehouse');
      await startRun(owner, second.warehouseId);

      await owner.get(activePath()).expect(404);
    });

    it('returns a stopped simulation by id', async () => {
      const { id } = await startWithStatus('STOPPED');

      const response = await owner.get(`/simulation-runs/${id}`).expect(200);

      const run = await findRun(id);
      expect(response.body).toMatchObject({
        id,
        status: 'STOPPED',
        endedAt: run.endedAt?.toISOString(),
      });
    });
  });

  describe('history', () => {
    const listRuns = async (query = '') => {
      const response = await owner
        .get(`/warehouses/${world.warehouseId}/simulation-runs${query}`)
        .expect(200);

      return simulationRunsResponseSchema.parse(response.body);
    };
    const createStoppedRun = async (minute: number, id: string) => {
      const date = new Date(Date.UTC(2026, 10, 1, 12, minute));
      await prisma.simulationRun.create({
        data: {
          id,
          warehouseId: world.warehouseId,
          status: 'STOPPED',
          startedAt: date,
          endedAt: date,
        },
      });

      return id;
    };
    const makeId = (digit: number) =>
      `${String(digit).repeat(8)}-0000-4000-8000-000000000000`;

    it('is empty before the first start', async () => {
      expect(await listRuns()).toEqual({ items: [], nextCursor: null });
    });

    it('lists the newest runs first and breaks ties by id', async () => {
      const oldest = await createStoppedRun(1, makeId(9));
      const tieLow = await createStoppedRun(2, makeId(1));
      const tieHigh = await createStoppedRun(2, makeId(2));
      const active = await startRun(owner, world.warehouseId);

      const { items, nextCursor } = await listRuns();

      expect(items.map(({ id }) => id)).toEqual([
        active.id,
        tieHigh,
        tieLow,
        oldest,
      ]);
      expect(items[0]).toEqual(active);
      expect(nextCursor).toBeNull();
    });

    it.each([1, 2, 3])(
      'returns every run once in pages of %i',
      async (limit) => {
        for (const digit of [1, 2, 3, 4, 5]) {
          await createStoppedRun(Math.ceil(digit / 2), makeId(digit));
        }
        const seen: string[] = [];
        let cursor: string | null = null;

        do {
          const page = await listRuns(
            `?limit=${String(limit)}${cursor ? `&cursor=${cursor}` : ''}`,
          );
          expect(page.items.length).toBeLessThanOrEqual(limit);
          seen.push(...page.items.map(({ id }) => id));
          cursor = page.nextCursor;
        } while (cursor);

        expect(seen).toEqual([5, 4, 3, 2, 1].map(makeId));
      },
    );

    it('has no next page when the limit matches the number of runs', async () => {
      await createStoppedRun(1, makeId(1));
      await createStoppedRun(2, makeId(2));

      expect(await listRuns('?limit=2')).toMatchObject({ nextCursor: null });
    });

    it('lists only the runs of the requested warehouse', async () => {
      const second = await createWorld(prisma, ownerId, 'Second warehouse');
      await startRun(owner, second.warehouseId);

      expect(await listRuns()).toEqual({ items: [], nextCursor: null });
    });

    it.each(['limit=0', 'limit=201', 'limit=x', 'cursor=x', 'page=1'])(
      'rejects ?%s',
      async (query) => {
        const response = await owner
          .get(`/warehouses/${world.warehouseId}/simulation-runs?${query}`)
          .expect(400);
        expect(apiErrorSchema.parse(response.body).statusCode).toBe(400);
      },
    );

    it('rejects an unknown cursor and a cursor of another warehouse', async () => {
      const second = await createWorld(prisma, ownerId, 'Second warehouse');
      const foreign = await startRun(owner, second.warehouseId);

      for (const cursor of [randomUUID(), foreign.id]) {
        await owner
          .get(
            `/warehouses/${world.warehouseId}/simulation-runs?cursor=${cursor}`,
          )
          .expect(400);
      }
    });
  });

  describe('input validation', () => {
    it.each([
      { tickDurationMs: 49 },
      { tickDurationMs: 5001 },
      { tickDurationMs: 100.5 },
      { tickDurationMs: '500' },
      { tickDurationMs: null },
      { unknown: true },
      [],
    ])('rejects starting with %j', async (body) => {
      const response = await requestStart(
        owner,
        world.warehouseId,
        body,
      ).expect(400);

      expect(apiErrorSchema.parse(response.body).statusCode).toBe(400);
      expect(await findRuns()).toEqual([]);
    });

    it('rejects malformed JSON', async () => {
      await owner
        .send('post', `/warehouses/${world.warehouseId}/simulation-runs`)
        .set('Content-Type', 'application/json')
        .send('{"tickDurationMs":')
        .expect(400);
    });

    it('rejects malformed ids', async () => {
      await requestStart(owner, 'not-a-uuid').expect(400);
      await owner.get('/warehouses/not-a-uuid/simulation-runs').expect(400);
      await owner
        .get('/warehouses/not-a-uuid/simulation-runs/active')
        .expect(400);
      await owner.get('/simulation-runs/not-a-uuid').expect(400);
      for (const command of ['pause', 'resume', 'stop'] as const) {
        await requestCommand(owner, 'not-a-uuid', command).expect(400);
      }
    });

    it('does not know other commands', async () => {
      const { id } = await startRun(owner, world.warehouseId);

      await requestCommand(owner, id, 'restart' as RunCommand).expect(404);
    });
  });

  describe('access', () => {
    const endpoints: readonly Endpoint[] = [
      ['post', 'warehouse', ''],
      ['get', 'warehouse', ''],
      ['get', 'warehouse', '/active'],
      ['get', 'run', ''],
      ['post', 'run', '/pause'],
      ['post', 'run', '/resume'],
      ['post', 'run', '/stop'],
    ];
    const commands = endpoints.filter(([method]) => method === 'post');
    const pathOf = (
      [, resource, suffix]: Endpoint,
      { warehouseId, runId }: { warehouseId: string; runId: string },
    ) =>
      resource === 'warehouse'
        ? `/warehouses/${warehouseId}/simulation-runs${suffix}`
        : `/simulation-runs/${runId}${suffix}`;
    const send = (
      session: Session,
      route: Endpoint,
      ids: { warehouseId: string; runId: string },
    ) =>
      route[0] === 'get'
        ? session.get(pathOf(route, ids))
        : session.send('post', pathOf(route, ids));
    let runId: string;
    let ids: { warehouseId: string; runId: string };

    beforeEach(async () => {
      runId = (await startRun(owner, world.warehouseId)).id;
      ids = { warehouseId: world.warehouseId, runId };
    });

    const expectUntouched = async () => {
      expect(await findRuns()).toMatchObject([
        { id: runId, status: 'RUNNING' },
      ]);
      expect(await findEventTypes(runId)).toEqual(['SIMULATION_STARTED']);
    };

    it.each(endpoints)('%s %s%s requires a session', async (...route) => {
      const server = app?.getHttpServer();

      if (!server) {
        throw new Error('The application is not running');
      }
      const path = pathOf(route, ids);
      const [method] = route;
      await request(server)[method](path).expect(401);
      const forged = request(server)[method](path);
      await forged.set('Cookie', 'access_token=forged').expect(401);
      await expectUntouched();
    });

    it.each(commands)('%s %s%s requires a CSRF token', async (...route) => {
      const missing = await owner.agent.post(pathOf(route, ids)).expect(403);
      expect(missing.body).toMatchObject({ code: 'CSRF_REJECTED' });
      await owner.agent
        .post(pathOf(route, ids))
        .set('X-CSRF-Token', 'forged')
        .expect(403);
      await expectUntouched();
    });

    it.each(endpoints)(
      '%s %s%s answers a stranger as if nothing existed',
      async (...route) => {
        const unknown = { warehouseId: randomUUID(), runId: randomUUID() };

        const foreignResponse = await send(other, route, ids).expect(404);
        const unknownResponse = await send(other, route, unknown).expect(404);

        expect(foreignResponse.body).toEqual(unknownResponse.body);
        expect(apiErrorSchema.parse(foreignResponse.body).statusCode).toBe(404);
        await expectUntouched();
      },
    );

    it('does not wait for a lock on the warehouse of another user', async () => {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM warehouses WHERE id = ${world.warehouseId}::uuid FOR UPDATE
        `;
        const started = Date.now();
        await send(other, ['post', 'warehouse', ''], ids).expect(404);
        await send(other, ['post', 'run', '/stop'], ids).expect(404);

        expect(Date.now() - started).toBeLessThan(1500);
      });
    });
  });

  it('documents every endpoint in Swagger', async () => {
    const response = await owner.get('/docs-json').expect(200);
    const { paths } = response.body as {
      paths: Record<string, Record<string, { operationId?: string }>>;
    };

    expect(
      Object.entries(paths)
        .filter(([path]) => path.includes('simulation-runs'))
        .flatMap(([, operations]) =>
          Object.values(operations).map(({ operationId }) => operationId),
        )
        .sort(),
    ).toEqual([
      'breakDownRobot',
      'getActiveSimulation',
      'getSimulationRobot',
      'getSimulationRobotRoute',
      'getSimulationRun',
      'listSimulationAlerts',
      'listSimulationEvents',
      'listSimulationRobots',
      'listSimulationRuns',
      'pauseSimulation',
      'recoverRobot',
      'resumeSimulation',
      'startSimulation',
      'stopSimulation',
    ]);
  });
});
