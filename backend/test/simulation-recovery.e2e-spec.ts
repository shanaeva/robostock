import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { SimulationRecoveryService } from '../src/modules/simulation/simulation-recovery.service.js';
import { SimulationService } from '../src/modules/simulation/simulation.service.js';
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
  removeEventFailure,
  requestStart,
  startTestApp,
  type TestApp,
  type World,
} from './simulation-fixture.js';

describe('Simulation recovery with PostgreSQL', () => {
  const ownerEmail = 'recovery-owner@example.com';
  const recoveredEvent = {
    eventType: 'SIMULATION_STOPPED',
    tick: 9n,
    payload: { reason: 'SERVER_RESTART' },
  };
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let world: World;

  const boot = async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
  };
  const restart = async () => {
    await app.close();
    await boot();
  };
  const recover = () =>
    app.get(SimulationRecoveryService).onApplicationBootstrap();
  const findRun = (id: string) =>
    prisma.simulationRun.findUniqueOrThrow({ where: { id } });
  const findStopEvents = async (runId: string) =>
    (await findEvents(prisma, runId)).filter(
      ({ eventType }) => eventType === 'SIMULATION_STOPPED',
    );
  const startInterruptedRun = async (target = world) => {
    const task = await assignTask(prisma, target, { loaded: true });
    const { id: runId } = await app
      .get(SimulationService)
      .start(ownerId, target.warehouseId, { tickDurationMs: 500 });
    await driveRobot(prisma, runId, target.robotId, 12, 13);
    await prisma.simulationRun.update({
      where: { id: runId },
      data: { currentTick: 9 },
    });

    return { runId, taskId: task.id };
  };

  beforeAll(async () => {
    await boot();
    ownerId = (await createUser(prisma, ownerEmail)).id;
  });

  beforeEach(async () => {
    world = await createWorld(prisma, ownerId);
  });

  afterEach(async () => {
    await removeEventFailure(prisma);
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  it.each(['RUNNING', 'PAUSED'] as const)(
    'stops a %s run after a restart and keeps its committed state',
    async (status) => {
      const { runId, taskId } = await startInterruptedRun();
      const taskBefore = await prisma.transportTask.findUnique({
        where: { id: taskId },
      });
      const route = await prisma.route.create({
        data: {
          simulationRunId: runId,
          robotId: world.robotId,
          targetX: 15,
          targetY: 16,
          algorithm: 'BFS',
          createdTick: 0,
        },
      });

      if (status === 'PAUSED') {
        await app.get(SimulationService).pause(ownerId, runId);
      }

      await restart();

      expect(await findRun(runId)).toMatchObject({
        status: 'STOPPED',
        currentTick: 9n,
        endedAt: expect.any(Date) as Date,
      });
      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 12,
        y: 13,
        carriedTaskId: taskId,
      });
      expect(await findRobot(prisma, world.secondRobotId)).toEqual({
        x: 5,
        y: 4,
        carriedTaskId: null,
      });
      expect(
        await prisma.transportTask.findUnique({ where: { id: taskId } }),
      ).toEqual(taskBefore);
      expect(
        await prisma.taskAssignment.findMany({
          where: { simulationRunId: runId },
        }),
      ).toMatchObject([
        { taskId, status: 'CANCELLED', finishedAt: expect.any(Date) as Date },
      ]);
      expect(
        await prisma.route.findUnique({ where: { id: route.id } }),
      ).toMatchObject({ status: 'REPLACED' });
      expect(await findStopEvents(runId)).toEqual([recoveredEvent]);
    },
  );

  it('lets the owner edit and continue after the recovery', async () => {
    const { taskId } = await startInterruptedRun();
    await restart();
    const owner = await login(app, ownerEmail);

    await owner
      .send('patch', `/warehouses/${world.warehouseId}/objects`, {
        changes: [
          {
            type: 'move',
            objectType: 'robot',
            objectId: world.robotId,
            x: 14,
            y: 13,
          },
        ],
      })
      .expect(204);
    const response = await requestStart(owner, world.warehouseId).expect(201);

    const { id } = response.body as { id: string };
    expect(await findState(prisma, id, world.robotId)).toEqual({
      x: 14,
      y: 13,
      phase: 'TO_DROPOFF',
      targetX: 15,
      targetY: 16,
    });
    expect(await findRobot(prisma, world.robotId)).toMatchObject({
      carriedTaskId: taskId,
    });
  });

  it('recovers every warehouse and leaves finished runs alone', async () => {
    const simulation = app.get(SimulationService);
    const finished = await simulation.start(ownerId, world.warehouseId, {
      tickDurationMs: 500,
    });
    await simulation.stop(ownerId, finished.id);
    const finishedBefore = await findRun(finished.id);
    const second = await createWorld(prisma, ownerId, 'Second warehouse');
    const first = await startInterruptedRun();
    const parallel = await startInterruptedRun(second);

    await restart();

    for (const { runId } of [first, parallel]) {
      expect(await findRun(runId)).toMatchObject({ status: 'STOPPED' });
    }
    expect(await findRobot(prisma, second.robotId)).toMatchObject({
      x: 12,
      y: 13,
      carriedTaskId: parallel.taskId,
    });
    expect(await findRun(finished.id)).toEqual(finishedBefore);
    expect(await findStopEvents(finished.id)).toHaveLength(1);
  });

  it('starts normally when nothing was interrupted', async () => {
    await restart();

    expect(await findRobot(prisma, world.robotId)).toEqual({
      x: 5,
      y: 6,
      carriedTaskId: null,
    });
  });

  it('changes nothing when it runs again', async () => {
    const { runId } = await startInterruptedRun();
    await restart();
    const recovered = await findRun(runId);
    await prisma.robot.update({
      where: { id: world.robotId },
      data: { x: 18, y: 1 },
    });

    await recover();
    await restart();

    expect(await findRun(runId)).toEqual(recovered);
    expect(await findRobot(prisma, world.robotId)).toMatchObject({
      x: 18,
      y: 1,
    });
    expect(await findStopEvents(runId)).toHaveLength(1);
  });

  it('stops a run once when recoveries overlap', async () => {
    const { runId } = await startInterruptedRun();

    await Promise.all([recover(), recover(), recover()]);

    expect(await findRun(runId)).toMatchObject({ status: 'STOPPED' });
    expect(await findStopEvents(runId)).toEqual([recoveredEvent]);
  });

  describe('when recovering a run fails', () => {
    let broken: Awaited<ReturnType<typeof startInterruptedRun>>;
    let healthy: Awaited<ReturnType<typeof startInterruptedRun>>;

    beforeEach(async () => {
      const second = await createWorld(prisma, ownerId, 'Second warehouse');
      broken = await startInterruptedRun();
      healthy = await startInterruptedRun(second);
      await injectEventFailure(
        prisma,
        `NEW."simulationRunId" = '${broken.runId}'`,
      );
      await restart();
    });

    it('keeps the run, its cargo and its assignment untouched', async () => {
      expect(await findRun(broken.runId)).toMatchObject({
        status: 'RUNNING',
        currentTick: 9n,
        endedAt: null,
      });
      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 5,
        y: 6,
        carriedTaskId: broken.taskId,
      });
      expect(
        await findState(prisma, broken.runId, world.robotId),
      ).toMatchObject({ x: 12, y: 13 });
      expect(
        await prisma.taskAssignment.findMany({
          where: { simulationRunId: broken.runId },
        }),
      ).toMatchObject([{ status: 'ACTIVE', finishedAt: null }]);
    });

    it('keeps the warehouse locked', async () => {
      const owner = await login(app, ownerEmail);

      await owner
        .send('patch', `/warehouses/${world.warehouseId}/objects`, {
          changes: [
            {
              type: 'move',
              objectType: 'robot',
              objectId: world.robotId,
              x: 4,
              y: 5,
            },
          ],
        })
        .expect(409);
      await requestStart(owner, world.warehouseId).expect(409);
      await owner
        .send('delete', `/warehouses/${world.warehouseId}`)
        .expect(409);
    });

    it('still recovers the other runs', async () => {
      expect(await findRun(healthy.runId)).toMatchObject({ status: 'STOPPED' });
    });

    it('recovers the run on the next restart', async () => {
      await removeEventFailure(prisma);

      await restart();

      expect(await findRun(broken.runId)).toMatchObject({ status: 'STOPPED' });
      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 12,
        y: 13,
        carriedTaskId: broken.taskId,
      });
      expect(await findStopEvents(broken.runId)).toEqual([recoveredEvent]);
    });

    it('lets the owner stop the run by hand', async () => {
      await removeEventFailure(prisma);
      const owner = await login(app, ownerEmail);

      await commandRun(owner, broken.runId, 'stop');

      expect(await findRobot(prisma, world.robotId)).toEqual({
        x: 12,
        y: 13,
        carriedTaskId: broken.taskId,
      });
    });
  });
});
