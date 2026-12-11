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
import {
  transportTaskDetailsSchema,
  transportTaskSchema,
  transportTasksResponseSchema,
} from '../src/modules/transport-tasks/transport-tasks.schemas.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  commandRun,
  createMapWorld,
  createUser,
  findEvents,
  login,
  queueOnWarehouse,
  startRun,
  startTestApp,
  type MapWorld,
  type Session,
  type TestApp,
} from './simulation-fixture.js';

describe('Transport tasks API with PostgreSQL', () => {
  const ownerEmail = 'tasks-owner@example.com';
  const otherEmail = 'tasks-other@example.com';
  const rows = ['.......', '.<...>.', 'a......'];
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: MapWorld;

  const tasksPath = (warehouseId = world.warehouseId) =>
    `/warehouses/${warehouseId}/transport-tasks`;
  const requestCreate = (body: object = world.platforms, session = owner) =>
    session.send('post', tasksPath(), body);
  const create = async () => {
    const response = await requestCreate().expect(201);

    return transportTaskSchema.parse(response.body);
  };
  const get = async (id: string) => {
    const response = await owner.get(`/transport-tasks/${id}`).expect(200);

    return transportTaskDetailsSchema.parse(response.body);
  };
  const list = async (query = '') => {
    const response = await owner.get(`${tasksPath()}${query}`).expect(200);

    return transportTasksResponseSchema.parse(response.body);
  };
  const countTasks = () =>
    prisma.transportTask.count({ where: { warehouse: { ownerId } } });
  const tickTimes = async (runId: string, count: number) => {
    for (let index = 0; index < count; index += 1) {
      await app
        .get(SimulationTickService)
        .tick({ runId, warehouseId: world.warehouseId, ownerId });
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
    world = await createMapWorld(prisma, ownerId, rows);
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

  describe('create', () => {
    it('queues a task between two platforms', async () => {
      const response = await requestCreate().expect(201);

      const task = await prisma.transportTask.findFirstOrThrow();
      expect(response.body).toEqual({
        id: task.id,
        warehouseId: world.warehouseId,
        ...world.platforms,
        pickup: { x: 2, y: 1 },
        dropoff: { x: 4, y: 1 },
        status: 'QUEUED',
        assignedRobotId: null,
        errorReason: null,
        createdByUserId: ownerId,
        createdAt: task.createdAt.toISOString(),
        completedAt: null,
      });
      expect(task).toMatchObject({
        ...world.platforms,
        pickupX: 2,
        pickupY: 1,
        dropoffX: 4,
        dropoffY: 1,
      });
    });

    it('accepts ids in any case', async () => {
      await requestCreate({
        pickupPlatformId: world.platforms.pickupPlatformId.toUpperCase(),
        dropoffPlatformId: world.platforms.dropoffPlatformId.toUpperCase(),
      }).expect(201);
    });

    it('uses a cell that only a robot stands on', async () => {
      await prisma.robot.update({
        where: { id: world.robotId('a') },
        data: { x: 2, y: 1 },
      });

      expect(await create()).toMatchObject({ pickup: { x: 2, y: 1 } });
    });

    it.each(['RUNNING', 'PAUSED'] as const)(
      'records the event in a %s run',
      async (status) => {
        const run = await startRun(owner, world.warehouseId);
        await tickTimes(run.id, 2);

        if (status === 'PAUSED') {
          await commandRun(owner, run.id, 'pause');
        }
        const { id: taskId } = await create();

        expect(
          await prisma.simulationEvent.findMany({ where: { taskId } }),
        ).toMatchObject([
          {
            simulationRunId: run.id,
            eventType: 'TASK_CREATED',
            tick: 2n,
            robotId: null,
          },
        ]);
      },
    );

    it('records no event without an active run', async () => {
      const run = await startRun(owner, world.warehouseId);
      await commandRun(owner, run.id, 'stop');
      const before = await findEvents(prisma, run.id);

      await create();

      expect(await findEvents(prisma, run.id)).toEqual(before);
    });

    describe('rejects', () => {
      afterEach(async () => {
        expect(await countTasks()).toBe(0);
      });

      it.each([
        ['coordinates', { pickup: { x: 2, y: 1 }, dropoff: { x: 4, y: 1 } }],
        ['nothing', {}],
        ['only one platform', { pickupPlatformId: randomUUID() }],
        [
          'a null platform',
          { pickupPlatformId: null, dropoffPlatformId: randomUUID() },
        ],
        [
          'a malformed id',
          { pickupPlatformId: 'x', dropoffPlatformId: randomUUID() },
        ],
      ])('%s as malformed', async (_name, body) => {
        await requestCreate(body).expect(400);
      });

      it('platforms together with coordinates as malformed', async () => {
        await requestCreate({
          ...world.platforms,
          pickup: { x: 2, y: 1 },
        }).expect(400);
      });

      it.each(['pickupPlatformId', 'dropoffPlatformId'])(
        'an unknown %s',
        async (field) => {
          await requestCreate({
            ...world.platforms,
            [field]: randomUUID(),
          }).expect(404, {
            statusCode: 404,
            message: 'Платформа не найдена.',
          });
        },
      );

      it('a platform of another warehouse of the same owner', async () => {
        const second = await createMapWorld(prisma, ownerId, rows);

        await requestCreate({
          ...world.platforms,
          dropoffPlatformId: second.platforms.dropoffPlatformId,
        }).expect(404);
      });

      it.each([
        ['<', '<', 'Отвозить груз можно только на отгрузочную платформу.'],
        ['>', '>', 'Забирать груз можно только с приёмочной платформы.'],
        ['>', '<', 'Забирать груз можно только с приёмочной платформы.'],
      ])('a trip from %s to %s', async (from, to, message) => {
        await requestCreate({
          pickupPlatformId: world.robotId(from),
          dropoffPlatformId: world.robotId(to),
        }).expect(422, { statusCode: 422, message });
      });

      it.each([
        ['are cut off from each other', ['<.#.>', '..#..', 'a.#..']],
        ['have no free cell', ['#####', '#<#>.', '##a..']],
        ['share their only free cell', ['<.>', '###', 'a..']],
      ])('platforms that %s', async (_name, map) => {
        world = await createMapWorld(prisma, ownerId, map);

        await requestCreate().expect(422, {
          statusCode: 422,
          message:
            'К платформам нельзя подъехать: рядом нет свободных клеток или между ними нет пути.',
        });
      });

      it('a warehouse that stays locked', async () => {
        await prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`
              SELECT id FROM warehouses WHERE id = ${world.warehouseId}::uuid FOR UPDATE
            `;
            await requestCreate().expect(503);
          },
          { timeout: 8000 },
        );
      });
    });

    describe('racing with the editor', () => {
      const removePlatform = () =>
        owner.send('patch', `/warehouses/${world.warehouseId}/objects`, {
          changes: [
            {
              type: 'delete',
              objectType: 'shipping',
              objectId: world.platforms.dropoffPlatformId,
            },
          ],
        });

      it('finds no platform that was deleted first', async () => {
        const [removed, created] = await queueOnWarehouse(
          prisma,
          world.warehouseId,
          [removePlatform, () => requestCreate()],
        );

        expect([removed?.status, created?.status]).toEqual([204, 404]);
      });

      it('protects the platform when the task comes first', async () => {
        const [created, removed] = await queueOnWarehouse(
          prisma,
          world.warehouseId,
          [() => requestCreate(), removePlatform],
        );

        expect([created?.status, removed?.status]).toEqual([201, 422]);
      });
    });
  });

  describe('list', () => {
    const insert = (count: number, status: 'QUEUED' | 'ERROR' = 'QUEUED') =>
      prisma.transportTask.createManyAndReturn({
        data: Array.from({ length: count }, (_, index) => ({
          warehouseId: world.warehouseId,
          ...world.platforms,
          pickupX: 2,
          pickupY: 1,
          dropoffX: 4,
          dropoffY: 1,
          status,
          errorReason: status === 'ERROR' ? 'X' : null,
          createdAt: new Date(
            Date.UTC(2026, 0, 1, 0, 0, Math.floor(index / 2)),
          ),
        })),
      });
    const sortedIds = (tasks: { id: string; createdAt: Date }[]) =>
      tasks
        .toSorted(
          (a, b) =>
            Number(a.createdAt) - Number(b.createdAt) || (a.id < b.id ? -1 : 1),
        )
        .map(({ id }) => id);

    it('is empty without tasks', async () => {
      expect(await list()).toEqual({ items: [], nextCursor: null });
    });

    it.each([1, 2, 3, 5, 7])(
      'walks through every task, oldest first, by %i',
      async (limit) => {
        const ids = sortedIds(await insert(7));
        const seen: string[] = [];
        let cursor: string | null = null;

        do {
          const page = await list(
            `?limit=${String(limit)}${cursor ? `&cursor=${cursor}` : ''}`,
          );
          seen.push(...page.items.map(({ id }) => id));
          cursor = page.nextCursor;
        } while (cursor);

        expect(seen).toEqual(ids);
      },
    );

    it('loses no task when the last one changes its status between pages', async () => {
      const ids = sortedIds(await insert(4));
      const first = await list('?status=QUEUED&limit=2');
      await prisma.transportTask.update({
        where: { id: first.nextCursor ?? '' },
        data: { status: 'ERROR', errorReason: 'X' },
      });

      const second = await list(
        `?status=QUEUED&limit=2&cursor=${first.nextCursor ?? ''}`,
      );

      expect(second.items.map(({ id }) => id)).toEqual(ids.slice(2));
    });

    it('filters by status', async () => {
      await insert(2);
      const failed = await insert(1, 'ERROR');

      expect((await list('?status=ERROR')).items).toMatchObject(
        failed.map(({ id }) => ({ id, status: 'ERROR', errorReason: 'X' })),
      );
      expect((await list('?status=QUEUED')).items).toHaveLength(2);
      expect((await list('?status=COMPLETED')).items).toEqual([]);
    });

    it('leaves out other warehouses', async () => {
      await insert(1);
      world = await createMapWorld(prisma, ownerId, rows);

      expect((await list()).items).toEqual([]);
    });

    it('shows an old task without platforms', async () => {
      await prisma.transportTask.create({
        data: {
          warehouseId: world.warehouseId,
          pickupX: 0,
          pickupY: 0,
          dropoffX: 6,
          dropoffY: 2,
        },
      });

      expect((await list()).items).toMatchObject([
        {
          pickupPlatformId: null,
          dropoffPlatformId: null,
          pickup: { x: 0, y: 0 },
          dropoff: { x: 6, y: 2 },
          createdByUserId: null,
        },
      ]);
    });

    it.each(['limit=0', 'limit=201', 'status=DONE', 'cursor=x', 'page=1'])(
      'rejects %s',
      async (query) => {
        await owner.get(`${tasksPath()}?${query}`).expect(400);
      },
    );

    it('rejects an unknown cursor and a cursor of another warehouse', async () => {
      const [task] = await insert(1);
      world = await createMapWorld(prisma, ownerId, rows);

      for (const cursor of [randomUUID(), task?.id ?? '']) {
        await owner.get(`${tasksPath()}?cursor=${cursor}`).expect(400);
      }
    });
  });

  describe('get', () => {
    it('shows the assignment of the current run only', async () => {
      const { id } = await create();
      expect(await get(id)).toMatchObject({
        status: 'QUEUED',
        assignment: null,
      });

      const run = await startRun(owner, world.warehouseId);
      await tickTimes(run.id, 1);
      const assignment = await prisma.taskAssignment.findFirstOrThrow({
        where: { taskId: id },
      });
      expect(await get(id)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: world.robotId('a'),
        assignment: {
          id: assignment.id,
          taskId: id,
          robotId: world.robotId('a'),
          simulationRunId: run.id,
          status: 'ACTIVE',
          assignedTick: 1,
          assignedAt: assignment.assignedAt.toISOString(),
          finishedAt: null,
        },
      });

      await commandRun(owner, run.id, 'stop');
      expect(await get(id)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: world.robotId('a'),
        assignment: null,
      });
    });

    it('shows a completed task', async () => {
      const { id } = await create();
      const run = await startRun(owner, world.warehouseId);
      await tickTimes(run.id, 10);

      const task = await get(id);

      expect(task).toMatchObject({
        status: 'COMPLETED',
        ...world.platforms,
        assignedRobotId: null,
        assignment: null,
      });
      expect(task.completedAt).not.toBeNull();
    });

    it.each([
      ['an unknown id', randomUUID(), 404],
      ['a malformed id', 'x', 400],
    ])('rejects %s', async (_name, id, status) => {
      await owner.get(`/transport-tasks/${id}`).expect(status);
    });
  });

  describe('access', () => {
    it('requires a session', async () => {
      const { id } = await create();
      const server = app.getHttpServer();

      await request(server).get(tasksPath()).expect(401);
      await request(server).get(`/transport-tasks/${id}`).expect(401);
      await request(server).post(tasksPath()).send(world.platforms).expect(401);
      expect(await countTasks()).toBe(1);
    });

    it('requires a CSRF token to create', async () => {
      const response = await owner.agent
        .post(tasksPath())
        .send(world.platforms)
        .expect(403);

      expect(response.body).toMatchObject({ code: 'CSRF_REJECTED' });
      expect(await countTasks()).toBe(0);
    });

    it('hides everything from a stranger', async () => {
      const { id } = await create();
      const notFound = (message: string) => ({ statusCode: 404, message });

      await requestCreate(world.platforms, other).expect(
        404,
        notFound('Склад не найден.'),
      );
      await other.get(tasksPath()).expect(404, notFound('Склад не найден.'));
      await other
        .get(`/transport-tasks/${id}`)
        .expect(404, notFound('Задание не найдено.'));
      expect(await countTasks()).toBe(1);
    });
  });

  it('documents nullable platforms in responses but not in requests', async () => {
    const response = await owner.get('/docs-json').expect(200);
    const { paths, components } = response.body as {
      paths: Record<string, Record<string, { operationId: string }>>;
      components: {
        schemas: Record<
          string,
          { required: string[]; properties: Record<string, unknown> }
        >;
      };
    };
    const operationIds = Object.entries(paths)
      .filter(([path]) => path.includes('transport-tasks'))
      .flatMap(([, methods]) =>
        Object.values(methods).map(({ operationId }) => operationId),
      );
    expect(operationIds.sort()).toEqual([
      'cancelTransportTask',
      'createTransportTask',
      'getTransportTask',
      'listTransportTasks',
    ]);
    const fields = ['pickupPlatformId', 'dropoffPlatformId'];
    const { CreateTransportTask, TransportTask } = components.schemas;

    for (const field of fields) {
      expect(
        JSON.stringify(CreateTransportTask?.properties[field]),
      ).not.toContain('null');
      expect(JSON.stringify(TransportTask?.properties[field])).toContain(
        'null',
      );
    }
    expect(CreateTransportTask?.required).toEqual(fields);
    expect(TransportTask?.required).toEqual(expect.arrayContaining(fields));
  });
});
