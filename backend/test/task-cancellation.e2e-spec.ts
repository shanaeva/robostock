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
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  commandRun,
  createMapWorld,
  createUser,
  login,
  queueOnWarehouse,
  startRun,
  startTestApp,
  type MapWorld,
  type Session,
  type TestApp,
} from './simulation-fixture.js';

describe('Cancelling transport tasks', () => {
  const ownerEmail = 'cancel-owner@example.com';
  const otherEmail = 'cancel-other@example.com';
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: MapWorld;
  let taskId: string;

  const cancel = (id = taskId, session = owner) =>
    session.send('post', `/transport-tasks/${id}/cancel`);
  const findTask = () =>
    prisma.transportTask.findUniqueOrThrow({ where: { id: taskId } });
  const tick = (runId: string) =>
    app
      .get(SimulationTickService)
      .tick({ runId, warehouseId: world.warehouseId, ownerId });
  const edit = (change: object) =>
    owner.send('patch', `/warehouses/${world.warehouseId}/objects`, {
      changes: [change],
    });

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    await createUser(prisma, otherEmail);
    owner = await login(app, ownerEmail);
    other = await login(app, otherEmail);
  });

  beforeEach(async () => {
    world = await createMapWorld(prisma, ownerId, ['a.<...>', '.......']);
    const response = await owner
      .send(
        'post',
        `/warehouses/${world.warehouseId}/transport-tasks`,
        world.platforms,
      )
      .expect(201);
    taskId = (response.body as { id: string }).id;
  });

  afterEach(async () => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  it('keeps a queued task in history as cancelled', async () => {
    const before = await findTask();

    const response = await cancel().expect(200);

    expect(response.body).toMatchObject({
      id: taskId,
      ...world.platforms,
      status: 'CANCELLED',
      assignedRobotId: null,
      completedAt: null,
      errorReason: null,
    });
    expect(await findTask()).toEqual({ ...before, status: 'CANCELLED' });
    const list = await owner
      .get(`/warehouses/${world.warehouseId}/transport-tasks?status=CANCELLED`)
      .expect(200);
    expect(list.body).toMatchObject({ items: [{ id: taskId }] });
  });

  it('cancels an old task without platforms', async () => {
    await prisma.transportTask.update({
      where: { id: taskId },
      data: { pickupPlatformId: null, dropoffPlatformId: null },
    });

    await cancel().expect(200);
  });

  it.each(['before the first run', 'after a run'])(
    'leaves no record %s',
    async (moment) => {
      if (moment === 'after a run') {
        const run = await startRun(owner, world.warehouseId);
        await commandRun(owner, run.id, 'stop');
      }

      await cancel().expect(200);

      expect(
        await prisma.simulationEvent.count({
          where: {
            simulationRun: { warehouseId: world.warehouseId },
            eventType: 'TASK_CANCELLED',
          },
        }),
      ).toBe(0);
    },
  );

  it('is recorded in the journal of an active run only', async () => {
    const findEvents = () =>
      prisma.simulationEvent.findMany({
        where: { taskId, eventType: 'TASK_CANCELLED' },
      });
    const second = await owner
      .send(
        'post',
        `/warehouses/${world.warehouseId}/transport-tasks`,
        world.platforms,
      )
      .expect(201);
    await cancel((second.body as { id: string }).id).expect(200);
    expect(
      await prisma.simulationEvent.count({
        where: { eventType: 'TASK_CANCELLED' },
      }),
    ).toBe(0);
    await prisma.robot.deleteMany({
      where: { warehouseId: world.warehouseId },
    });
    await prisma.robot.create({
      data: { warehouseId: world.warehouseId, name: 'far', x: 6, y: 1 },
    });
    const run = await startRun(owner, world.warehouseId);
    await prisma.robotRuntimeState.updateMany({
      where: { simulationRunId: run.id },
      data: { mode: 'FAULTY' },
    });
    await tick(run.id);

    await cancel().expect(200);
    await cancel().expect(409);

    expect(await findEvents()).toMatchObject([
      { simulationRunId: run.id, tick: 1n, robotId: null, payload: null },
    ]);
  });

  it('never assigns a cancelled task', async () => {
    const run = await startRun(owner, world.warehouseId);
    await cancel().expect(200);

    for (let count = 0; count < 5; count += 1) {
      await tick(run.id);
    }

    expect(await findTask()).toMatchObject({
      status: 'CANCELLED',
      assignedRobotId: null,
    });
    expect(await prisma.taskAssignment.count({ where: { taskId } })).toBe(0);
  });

  it.each(['IN_PROGRESS', 'COMPLETED', 'ERROR', 'CANCELLED'] as const)(
    'rejects a %s task',
    async (status) => {
      const isActive = status === 'IN_PROGRESS';
      await prisma.transportTask.update({
        where: { id: taskId },
        data: {
          status,
          assignedRobotId: isActive ? world.robotId('a') : null,
          completedAt: status === 'COMPLETED' ? new Date() : null,
          errorReason: status === 'ERROR' ? 'X' : null,
        },
      });

      if (isActive) {
        await prisma.robot.update({
          where: { id: world.robotId('a') },
          data: { carriedTaskId: taskId },
        });
      }
      const before = await findTask();

      await cancel().expect(409, {
        statusCode: 409,
        message: 'Отменить можно только задание, которое ещё в очереди.',
      });

      expect(await findTask()).toEqual(before);
    },
  );

  it('releases the cells and lets the platform move, but keeps its history', async () => {
    const platform = {
      objectType: 'receiving',
      objectId: world.platforms.pickupPlatformId,
    };
    const obstacle = {
      type: 'create',
      objectType: 'obstacle',
      objectId: randomUUID(),
      x: 3,
      y: 0,
    };
    await edit(obstacle).expect(422);
    await cancel().expect(200);

    await edit(obstacle).expect(204);
    await edit({ type: 'move', ...platform, x: 2, y: 1 }).expect(204);
    await edit({ type: 'delete', ...platform }).expect(422);
    expect(await findTask()).toMatchObject(world.platforms);
  });

  it.each(['cancel first', 'tick first'])(
    'is decided by the order of a simultaneous assignment: %s',
    async (order) => {
      const run = await startRun(owner, world.warehouseId);
      const operations: (() => PromiseLike<unknown>)[] = [
        () => cancel(),
        () => tick(run.id),
      ];
      const isCancelFirst = order === 'cancel first';

      const results = await queueOnWarehouse(
        prisma,
        world.warehouseId,
        isCancelFirst ? operations : operations.toReversed(),
      );

      const response = results[isCancelFirst ? 0 : 1];
      expect(response).toMatchObject({ status: isCancelFirst ? 200 : 409 });
      expect(await findTask()).toMatchObject({
        status: isCancelFirst ? 'CANCELLED' : 'IN_PROGRESS',
      });
      expect(await prisma.taskAssignment.count({ where: { taskId } })).toBe(
        isCancelFirst ? 0 : 1,
      );
    },
  );

  it('takes effect once when requested twice at the same time', async () => {
    const responses = await Promise.all([cancel(), cancel()]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it('is protected like every other command', async () => {
    const path = `/transport-tasks/${taskId}/cancel`;
    await request(app.getHttpServer()).post(path).expect(401);
    await owner.agent.post(path).expect(403);
    await cancel(taskId, other).expect(404);
    await cancel(randomUUID()).expect(404);
    await cancel('x').expect(400);

    expect(await findTask()).toMatchObject({ status: 'QUEUED' });
  });
});
