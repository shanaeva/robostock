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
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  commandRun,
  createMapWorld,
  createUser,
  login,
  startRun,
  startTestApp,
  type MapWorld,
  type Session,
  type TestApp,
} from './simulation-fixture.js';

type Status = 'QUEUED' | 'IN_PROGRESS' | 'COMPLETED' | 'ERROR';

describe('Editing a warehouse with transport tasks', () => {
  const ownerEmail = 'task-editing-owner@example.com';
  const rows = ['#......+', '.<...>.a', '........'];
  const pickup = { x: 2, y: 1 };
  const dropoff = { x: 4, y: 1 };
  const CELL_RESERVED = 'Cell is reserved by an unfinished task';
  const PLATFORM_BUSY =
    'Platform cannot be moved while it has an unfinished task';
  const PLATFORM_USED =
    'Platform cannot be deleted while transport tasks refer to it';
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let world: MapWorld;

  const insertTask = async (
    status: Status,
    {
      loaded = false,
      platforms = world.platforms,
    }: {
      loaded?: boolean;
      platforms?: Partial<MapWorld['platforms']>;
    } = {},
  ) => {
    const robotId = world.robotId('a');
    const task = await prisma.transportTask.create({
      data: {
        warehouseId: world.warehouseId,
        ...platforms,
        pickupX: pickup.x,
        pickupY: pickup.y,
        dropoffX: dropoff.x,
        dropoffY: dropoff.y,
        status,
        assignedRobotId: status === 'IN_PROGRESS' ? robotId : null,
        completedAt: status === 'COMPLETED' ? new Date() : null,
        errorReason: status === 'ERROR' ? 'X' : null,
      },
    });

    if (loaded) {
      await prisma.robot.update({
        where: { id: robotId },
        data: { carriedTaskId: task.id },
      });
    }

    return task;
  };
  const snapshot = async () => ({
    warehouse: await prisma.warehouse.findUnique({
      where: { id: world.warehouseId },
      include: {
        obstacles: { orderBy: { id: 'asc' } },
        stations: { orderBy: { id: 'asc' } },
        robots: { orderBy: { id: 'asc' } },
        platforms: { orderBy: { id: 'asc' } },
      },
    }),
    tasks: await prisma.transportTask.findMany({
      where: { warehouseId: world.warehouseId },
      orderBy: { id: 'asc' },
    }),
  });
  const edit = (...changes: object[]) =>
    owner.send('patch', `/warehouses/${world.warehouseId}/objects`, {
      changes,
    });
  const expectRejected = async (message: string, ...changes: object[]) => {
    const before = await snapshot();
    const response = await edit(...changes).expect(422);

    expect(response.body).toEqual({
      statusCode: 422,
      message: `Change ${String(changes.length - 1)}: ${message}`,
    });
    expect(await snapshot()).toEqual(before);
  };
  const platform = (side: 'receiving' | 'shipping') => ({
    objectType: side,
    objectId:
      side === 'receiving'
        ? world.platforms.pickupPlatformId
        : world.platforms.dropoffPlatformId,
  });
  const robot = () => ({ objectType: 'robot', objectId: world.robotId('a') });
  const createObstacle = (cell: { x: number; y: number }) => ({
    type: 'create',
    objectType: 'obstacle',
    objectId: randomUUID(),
    ...cell,
  });

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    owner = await login(app, ownerEmail);
  });

  beforeEach(async () => {
    world = await createMapWorld(prisma, ownerId, rows);
  });

  afterEach(async () => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  describe.each(['receiving', 'shipping'] as const)('a %s platform', (side) => {
    it.each<Status>(['QUEUED', 'IN_PROGRESS', 'COMPLETED', 'ERROR'])(
      'is never deleted once a %s task refers to it',
      async (status) => {
        await insertTask(status);

        await expectRejected(PLATFORM_USED, {
          type: 'delete',
          ...platform(side),
        });
      },
    );

    it.each<Status>(['QUEUED', 'IN_PROGRESS'])(
      'is not moved while a %s task needs it',
      async (status) => {
        await insertTask(status);

        await expectRejected(PLATFORM_BUSY, {
          type: 'move',
          ...platform(side),
          x: 6,
          y: 2,
        });
        await expectRejected(PLATFORM_BUSY, {
          type: 'moveGroup',
          moves: [{ ...platform(side), x: 6, y: 2 }],
        });
      },
    );

    it.each<Status>(['COMPLETED', 'ERROR'])(
      'can be moved after a %s task, which keeps its history',
      async (status) => {
        const task = await insertTask(status);

        await edit({ type: 'move', ...platform(side), x: 6, y: 2 }).expect(204);

        expect(
          await prisma.transportTask.findUnique({ where: { id: task.id } }),
        ).toEqual(task);
      },
    );

    it('can be rotated while a task needs it', async () => {
      await insertTask('QUEUED');

      await edit({
        type: 'rotate',
        ...platform(side),
        quarterTurns: 1,
      }).expect(204);
    });

    it('can be deleted without tasks', async () => {
      await insertTask('QUEUED', { platforms: {} });

      await edit({ type: 'delete', ...platform(side) }).expect(204);
    });

    it('is protected by the database as well', async () => {
      await insertTask('COMPLETED');

      await expect(
        prisma.platform.delete({ where: { id: platform(side).objectId } }),
      ).rejects.toMatchObject({ code: 'P2003' });
    });
  });

  describe('a cell that an unfinished task needs', () => {
    const cells = [
      ['pickup', pickup],
      ['dropoff', dropoff],
    ] as const;

    it.each(cells)('keeps new objects off its %s', async (_name, cell) => {
      await insertTask('QUEUED');

      await expectRejected(CELL_RESERVED, createObstacle(cell));
      await expectRejected(CELL_RESERVED, {
        type: 'create',
        objectType: 'receiving',
        objectId: randomUUID(),
        ...cell,
      });
    });

    it.each(cells)('keeps moved objects off its %s', async (_name, cell) => {
      await insertTask('QUEUED');
      const obstacle = await prisma.obstacle.findFirstOrThrow({
        where: { warehouseId: world.warehouseId },
      });
      const target = {
        objectType: 'obstacle',
        objectId: obstacle.id,
        ...cell,
      };

      await expectRejected(CELL_RESERVED, { type: 'move', ...target });
      await expectRejected(CELL_RESERVED, {
        type: 'moveGroup',
        moves: [target],
      });
      await expectRejected(CELL_RESERVED, {
        type: 'move',
        ...robot(),
        ...cell,
      });
    });

    it('rolls the whole batch back', async () => {
      await insertTask('QUEUED');

      await expectRejected(
        CELL_RESERVED,
        createObstacle({ x: 0, y: 2 }),
        { type: 'move', ...robot(), x: 6, y: 1 },
        createObstacle(dropoff),
      );
    });

    it('leaves the other cells free', async () => {
      await insertTask('QUEUED');

      await edit(
        createObstacle({ x: 3, y: 1 }),
        createObstacle({ x: 2, y: 2 }),
      ).expect(204);
    });

    it('is released step by step as the task progresses', async () => {
      const task = await insertTask('IN_PROGRESS');
      await expectRejected(CELL_RESERVED, createObstacle(pickup));

      await prisma.robot.update({
        where: { id: world.robotId('a') },
        data: { carriedTaskId: task.id },
      });
      await edit(createObstacle(pickup)).expect(204);
      await expectRejected(CELL_RESERVED, createObstacle(dropoff));

      await prisma.robot.update({
        where: { id: world.robotId('a') },
        data: { carriedTaskId: null },
      });
      await prisma.transportTask.update({
        where: { id: task.id },
        data: {
          status: 'COMPLETED',
          assignedRobotId: null,
          completedAt: new Date(),
        },
      });
      await edit(createObstacle(dropoff)).expect(204);
    });

    it('is protected for an old task without platforms too', async () => {
      await insertTask('QUEUED', { platforms: {} });

      await expectRejected(CELL_RESERVED, createObstacle(pickup));
      await expectRejected(CELL_RESERVED, createObstacle(dropoff));
    });

    it('matters only in its own warehouse', async () => {
      await insertTask('QUEUED');
      world = await createMapWorld(prisma, ownerId, rows);

      await edit(createObstacle(pickup)).expect(204);
    });
  });

  it('still answers 409 first while a simulation is active', async () => {
    await insertTask('QUEUED');
    const run = await startRun(owner, world.warehouseId);

    await edit(createObstacle(pickup)).expect(409);

    await commandRun(owner, run.id, 'stop');
    await expectRejected(CELL_RESERVED, createObstacle(pickup));
  });

  it('still deletes a whole warehouse with its tasks', async () => {
    await insertTask('COMPLETED');
    await insertTask('IN_PROGRESS', { loaded: true });

    await owner.send('delete', `/warehouses/${world.warehouseId}`).expect(204);

    expect(
      await prisma.transportTask.count({
        where: { warehouseId: world.warehouseId },
      }),
    ).toBe(0);
  });
});
