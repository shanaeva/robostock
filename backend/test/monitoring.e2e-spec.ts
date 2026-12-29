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
import type { AlertCategory } from '../src/generated/prisma/enums.js';
import {
  alertsResponseSchema,
  eventsResponseSchema,
} from '../src/modules/simulation/simulation-monitoring.schemas.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import { TransportTasksService } from '../src/modules/transport-tasks/transport-tasks.service.js';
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

describe('Simulation monitoring', () => {
  const ownerEmail = 'monitoring-owner@example.com';
  const otherEmail = 'monitoring-other@example.com';
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: MapWorld;
  let runId: string;

  const get = (list: 'events' | 'alerts', query = '', session = owner) =>
    session.get(`/simulation-runs/${runId}/${list}${query}`);
  const listEvents = async (query = '') =>
    eventsResponseSchema.parse((await get('events', query).expect(200)).body);
  const listAlerts = async (query = '') =>
    alertsResponseSchema.parse((await get('alerts', query).expect(200)).body);
  const listAllPages = async (list: typeof listEvents | typeof listAlerts) => {
    const ids: string[] = [];
    let cursor: string | null = null;

    do {
      const page: Awaited<ReturnType<typeof list>> = await list(
        `?limit=3${cursor ? `&cursor=${cursor}` : ''}`,
      );
      ids.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor);

    return ids;
  };
  const tickTimes = async (count: number) => {
    for (let index = 0; index < count; index += 1) {
      await app
        .get(SimulationTickService)
        .tick({ runId, warehouseId: world.warehouseId, ownerId });
    }
  };
  const createTask = () =>
    app
      .get(TransportTasksService)
      .create(ownerId, world.warehouseId, world.platforms);
  const openMap = async (
    rows: readonly string[],
    trips: Readonly<Record<string, string>> = {},
  ) => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
    world = await createMapWorld(prisma, ownerId, rows, trips);
    runId = (await startRun(owner, world.warehouseId)).id;
  };
  const createAlert = (
    letter: string | null,
    category: AlertCategory = 'DEADLOCK',
    data: object = {},
  ) =>
    prisma.alert.create({
      data: {
        simulationRunId: runId,
        robotId: letter === null ? null : world.robotId(letter),
        category,
        severity: 'CRITICAL',
        message: 'test',
        createdTick: 1,
        ...data,
      },
    });

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    await createUser(prisma, otherEmail);
    owner = await login(app, ownerEmail);
    other = await login(app, otherEmail);
  });

  beforeEach(() => openMap(['a.<...>', '......b']));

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

  describe('events', () => {
    it('tells the whole story of a delivery, newest first', async () => {
      const { id: taskId } = await createTask();
      await tickTimes(12);

      const { items, nextCursor } = await listEvents();

      expect(nextCursor).toBeNull();
      expect(
        items.toReversed().map(({ eventType, tick }) => [eventType, tick]),
      ).toEqual([
        ['SIMULATION_STARTED', 0],
        ['TASK_CREATED', 0],
        ['TASK_ASSIGNED', 1],
        ['ROBOT_PHASE_CHANGED', 1],
        ['ROBOT_PHASE_CHANGED', 4],
        ['ROBOT_LOADED', 5],
        ['ROBOT_PHASE_CHANGED', 5],
        ['ROBOT_PHASE_CHANGED', 7],
        ['ROBOT_UNLOADED', 8],
        ['TASK_COMPLETED', 8],
        ['ROBOT_PHASE_CHANGED', 8],
      ]);
      expect(
        items.find(({ eventType }) => eventType === 'ROBOT_LOADED'),
      ).toEqual({
        id: expect.any(String) as string,
        simulationRunId: runId,
        robotId: world.robotId('b'),
        taskId,
        tick: 5,
        eventType: 'ROBOT_LOADED',
        payload: { position: { x: 3, y: 0 } },
        createdAt: expect.any(String) as string,
      });
      expect(items.at(-1)).toMatchObject({
        robotId: null,
        taskId: null,
        payload: null,
      });
    });

    it('filters by robot, task, type and ticks', async () => {
      const first = await createTask();
      const second = await createTask();
      await tickTimes(12);
      const { items } = await listEvents('?limit=200');
      const query = async (text: string) =>
        (await listEvents(`?limit=200&${text}`)).items;
      const select = (test: (item: (typeof items)[number]) => boolean) =>
        items.filter(test);

      for (const letter of ['a', 'b']) {
        const robotId = world.robotId(letter);
        const expected = select((item) => item.robotId === robotId);
        expect(expected.length).toBeGreaterThan(0);
        expect(await query(`robotId=${robotId}`)).toEqual(expected);
      }

      for (const { id } of [first, second]) {
        const expected = select((item) => item.taskId === id);
        expect(expected.length).toBeGreaterThan(0);
        expect(await query(`taskId=${id}`)).toEqual(expected);
      }
      expect(await query('eventType=TASK_ASSIGNED')).toEqual(
        select(({ eventType }) => eventType === 'TASK_ASSIGNED'),
      );
      expect(await query('fromTick=2')).toEqual(
        select(({ tick }) => tick >= 2),
      );
      expect(await query('toTick=1')).toEqual(select(({ tick }) => tick <= 1));
      expect(await query('fromTick=1&toTick=1')).toEqual(
        select(({ tick }) => tick === 1),
      );
      expect(await query('fromTick=0&toTick=0')).toHaveLength(3);
      expect(await query(`robotId=${randomUUID()}`)).toEqual([]);
    });

    it('pages through everything once even while events are added', async () => {
      await createTask();
      await tickTimes(12);
      const before = (await listEvents('?limit=200')).items.map(({ id }) => id);

      expect(await listAllPages(listEvents)).toEqual(before);

      const first = await listEvents('?limit=3');
      await commandRun(owner, runId, 'pause');
      const second = await listEvents(
        `?limit=3&cursor=${first.nextCursor ?? ''}`,
      );
      expect(second.items.map(({ id }) => id)).toEqual(before.slice(3, 6));
    });

    it('keeps the filter on the next page', async () => {
      await createTask();
      await tickTimes(12);
      const query = '?eventType=ROBOT_PHASE_CHANGED&limit=3';
      const first = await listEvents(query);
      const second = await listEvents(
        `${query}&cursor=${first.nextCursor ?? ''}`,
      );

      expect(first.items).toHaveLength(3);
      expect(second.items).toHaveLength(2);
      expect(second.nextCursor).toBeNull();
      expect(
        second.items.every(
          ({ eventType }) => eventType === 'ROBOT_PHASE_CHANGED',
        ),
      ).toBe(true);
    });

    it('ends without a cursor on an exactly full page', async () => {
      const total = (await listEvents()).items.length;

      expect(await listEvents(`?limit=${String(total)}`)).toMatchObject({
        nextCursor: null,
      });
    });

    it('separates the runs of one warehouse', async () => {
      const firstRun = runId;
      await commandRun(owner, runId, 'stop');
      const [stopped] = (await listEvents()).items;
      runId = (await startRun(owner, world.warehouseId)).id;

      expect((await listEvents()).items).toHaveLength(1);
      await get('events', `?cursor=${stopped?.id ?? ''}`).expect(400);
      runId = firstRun;
      expect(
        (await listEvents()).items.map(({ eventType }) => eventType),
      ).toEqual(['SIMULATION_STOPPED', 'SIMULATION_STARTED']);
    });

    it('survives a payload that is not an object', async () => {
      await prisma.simulationEvent.createMany({
        data: [1, [1], 'x'].map((payload) => ({
          simulationRunId: runId,
          tick: 0,
          eventType: 'TASK_ERROR' as const,
          payload,
        })),
      });

      expect(
        (await listEvents('?eventType=TASK_ERROR')).items.map(
          ({ payload }) => payload,
        ),
      ).toEqual([null, null, null]);
    });
  });

  describe('alerts', () => {
    it('describes an alert', async () => {
      const { id, createdAt } = await createAlert('a');

      expect(await listAlerts()).toEqual({
        items: [
          {
            id,
            simulationRunId: runId,
            robotId: world.robotId('a'),
            taskId: null,
            category: 'DEADLOCK',
            severity: 'CRITICAL',
            message: 'test',
            status: 'OPEN',
            createdTick: 1,
            createdAt: createdAt.toISOString(),
            resolvedAt: null,
          },
        ],
        nextCursor: null,
      });
    });

    it('filters by status, category and severity', async () => {
      const resolvedAt = new Date();
      const open = await createAlert('a', 'UNREACHABLE_TARGET');
      const warning = await createAlert('a', 'STARVATION', {
        severity: 'WARNING',
      });
      const resolved = await createAlert('a', 'DEADLOCK', {
        status: 'RESOLVED',
        resolvedAt,
      });
      const idsOf = async (query: string) =>
        (await listAlerts(query)).items.map(({ id }) => id);

      expect(await idsOf('?status=RESOLVED')).toEqual([resolved.id]);
      expect((await idsOf('?status=OPEN')).sort()).toEqual(
        [open.id, warning.id].sort(),
      );
      expect(await idsOf('?category=UNREACHABLE_TARGET')).toEqual([open.id]);
      expect(await idsOf('?severity=WARNING')).toEqual([warning.id]);
      expect(await idsOf('?severity=WARNING&status=RESOLVED')).toEqual([]);
      expect((await listAlerts('?status=RESOLVED')).items).toMatchObject([
        { resolvedAt: resolvedAt.toISOString() },
      ]);
    });

    it('pages newest first even when alerts share a moment', async () => {
      const earlier = new Date('2026-01-01T00:00:00Z');
      const later = new Date('2026-01-02T00:00:00Z');

      for (const createdAt of [earlier, earlier, later, later, later, later]) {
        await createAlert('a', 'DEADLOCK', { createdAt });
      }
      const all = (await listAlerts()).items;

      expect(all.map(({ createdAt }) => createdAt)).toEqual([
        ...Array<string>(4).fill(later.toISOString()),
        ...Array<string>(2).fill(earlier.toISOString()),
      ]);
      expect(await listAllPages(listAlerts)).toEqual(all.map(({ id }) => id));
    });

    it('does not accept an alert of another run as a cursor', async () => {
      const { id } = await createAlert('a');
      await commandRun(owner, runId, 'stop');
      runId = (await startRun(owner, world.warehouseId)).id;

      expect(await listAlerts()).toMatchObject({ items: [] });
      await get('alerts', `?cursor=${id}`).expect(400);
    });
  });

  describe('alert lifecycle', () => {
    const statusOf = async (id: string) =>
      (await prisma.alert.findUniqueOrThrow({ where: { id } })).status;

    it('closes when the robot moves on along its own route', async () => {
      await openMap(['a...A'], { a: 'A' });
      await tickTimes(1);
      const { id } = await createAlert('a');

      await tickTimes(1);

      expect(await statusOf(id)).toBe('RESOLVED');
    });

    it('stays open while the robot stands still', async () => {
      await openMap(['ab.A'], { a: 'A' });
      const { id } = await createAlert('a');

      await tickTimes(3);

      expect(await statusOf(id)).toBe('OPEN');
    });

    it('closes when an idle robot has made way', async () => {
      await openMap(['.<.ai>.', '.......']);
      const { id } = await createAlert('i');
      await createTask();

      await tickTimes(15);

      expect(await statusOf(id)).toBe('RESOLVED');
    });

    it('opens for a target that is cut off during a wait', async () => {
      await openMap(['ab..A'], { a: 'A' });
      await prisma.robotRuntimeState.updateMany({
        where: { simulationRunId: runId, robotId: world.robotId('b') },
        data: { mode: 'FAULTY' },
      });
      await tickTimes(2);
      expect((await listAlerts()).items).toEqual([]);

      await prisma.obstacle.create({
        data: { warehouseId: world.warehouseId, x: 3, y: 0 },
      });
      await tickTimes(30);

      expect(
        (await listAlerts()).items.map(({ category, status }) => [
          category,
          status,
        ]),
      ).toEqual([['UNREACHABLE_TARGET', 'OPEN']]);
    });

    it('closes every alert when the run stops and no alert of other runs', async () => {
      const alerts = [await createAlert('a'), await createAlert(null)];
      const { warehouseId } = await createMapWorld(prisma, ownerId, ['a..']);
      const otherRun = await startRun(owner, warehouseId);
      const foreign = await createAlert(null, 'DEADLOCK', {
        simulationRunId: otherRun.id,
      });
      await commandRun(owner, runId, 'pause');
      expect(await statusOf(alerts[0]?.id ?? '')).toBe('OPEN');
      await commandRun(owner, runId, 'stop');
      const closed = (await listAlerts()).items;
      expect(closed.map(({ status }) => status)).toEqual([
        'RESOLVED',
        'RESOLVED',
      ]);
      expect(await statusOf(foreign.id)).toBe('OPEN');
      runId = (await startRun(owner, world.warehouseId)).id;
      await commandRun(owner, runId, 'stop');

      expect(await Promise.all(alerts.map(({ id }) => statusOf(id)))).toEqual([
        'RESOLVED',
        'RESOLVED',
      ]);
    });
  });

  describe.each(['events', 'alerts'] as const)('access to %s', (list) => {
    it('is limited to the owner', async () => {
      await request(app.getHttpServer())
        .get(`/simulation-runs/${runId}/${list}`)
        .expect(401);
      await get(list, '', other).expect(404, {
        statusCode: 404,
        message: 'Симуляция не найдена.',
      });
      await owner.get(`/simulation-runs/${randomUUID()}/${list}`).expect(404);
      await owner.get(`/simulation-runs/x/${list}`).expect(400);
    });

    it.each([
      'limit=0',
      'limit=201',
      'limit=1.5',
      'limit=x',
      'cursor=x',
      `cursor=${randomUUID()}`,
      'unknown=1',
      'status=x',
      'eventType=x',
      'robotId=x',
      'fromTick=-1',
      'toTick=x',
    ])('rejects "%s"', async (query) => {
      await get(list, `?${query}`).expect(400);
    });

    it('returns 50 rows unless asked for more', async () => {
      await (list === 'events'
        ? prisma.simulationEvent.createMany({
            data: Array.from({ length: 60 }, () => ({
              simulationRunId: runId,
              tick: 0,
              eventType: 'ROBOT_WAITING' as const,
            })),
          })
        : prisma.alert.createMany({
            data: Array.from({ length: 60 }, () => ({
              simulationRunId: runId,
              category: 'DEADLOCK' as const,
              severity: 'INFO' as const,
              message: 'test',
              createdTick: 0,
            })),
          }));
      const read = list === 'events' ? listEvents : listAlerts;

      expect((await read()).items).toHaveLength(50);
      expect((await read('?limit=200')).items.length).toBeGreaterThanOrEqual(
        60,
      );
    });
  });
});
