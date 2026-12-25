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
import {
  robotRouteSchema,
  robotStateSchema,
  robotStatesResponseSchema,
} from '../src/modules/simulation/simulation-robots.schemas.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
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

describe('Simulation robots API with PostgreSQL', () => {
  const ownerEmail = 'robots-owner@example.com';
  const otherEmail = 'robots-other@example.com';
  const rows = ['a...A', '.###.', 'b.c.B'];
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: MapWorld;
  let runId: string;

  const robotsPath = () => `/simulation-runs/${runId}/robots`;
  const robotPath = (letter: string) =>
    `${robotsPath()}/${world.robotId(letter)}`;
  const routePath = (letter: string) => `${robotPath(letter)}/route`;
  const getRobots = async (query = '') => {
    const response = await owner.get(`${robotsPath()}${query}`).expect(200);

    return robotStatesResponseSchema.parse(response.body).items;
  };
  const getRobot = async (letter: string) => {
    const response = await owner.get(robotPath(letter)).expect(200);

    return robotStateSchema.parse(response.body);
  };
  const getRoute = async (letter: string) => {
    const response = await owner.get(routePath(letter)).expect(200);

    return robotRouteSchema.parse(response.body);
  };
  const tickTimes = async (count: number) => {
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
    world = await createMapWorld(prisma, ownerId, rows, { a: 'A', b: 'B' });
    runId = (await startRun(owner, world.warehouseId)).id;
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

  describe('robot state', () => {
    it('describes a robot on its way', async () => {
      await tickTimes(2);

      const response = await owner.get(robotPath('a')).expect(200);

      expect(response.body).toEqual({
        robotId: world.robotId('a'),
        name: 'a',
        position: { x: 2, y: 0 },
        mode: 'ACTIVE',
        status: 'BUSY',
        phase: 'TO_PICKUP',
        currentTaskId: world.taskIds.get('a'),
        carriedTaskId: null,
        hasCargo: false,
        target: { x: 4, y: 0 },
        waitReason: null,
        waitingSinceTick: null,
        updatedTick: 2,
      });
    });

    it('describes a robot that waits', async () => {
      await tickTimes(3);

      expect(await getRobot('b')).toMatchObject({
        position: { x: 1, y: 2 },
        mode: 'WAITING',
        status: 'WAITING',
        phase: 'TO_PICKUP',
        waitReason: 'CELL_OCCUPIED',
        waitingSinceTick: 2,
        updatedTick: 2,
      });
    });

    it('describes a robot without a task', async () => {
      expect(await getRobot('c')).toEqual({
        robotId: world.robotId('c'),
        name: 'c',
        position: { x: 2, y: 2 },
        mode: 'ACTIVE',
        status: 'FREE',
        phase: 'IDLE',
        currentTaskId: null,
        carriedTaskId: null,
        hasCargo: false,
        target: null,
        waitReason: null,
        waitingSinceTick: null,
        updatedTick: 0,
      });
    });

    it('describes a robot with cargo after a restart', async () => {
      await commandRun(owner, runId, 'stop');
      const taskId = world.taskIds.get('a') ?? '';
      await prisma.robot.update({
        where: { id: world.robotId('a') },
        data: { carriedTaskId: taskId },
      });
      await prisma.transportTask.update({
        where: { id: taskId },
        data: { dropoffX: 3, dropoffY: 2 },
      });
      runId = (await startRun(owner, world.warehouseId)).id;

      expect(await getRobot('a')).toMatchObject({
        phase: 'TO_DROPOFF',
        status: 'BUSY',
        currentTaskId: taskId,
        carriedTaskId: taskId,
        hasCargo: true,
        target: { x: 3, y: 2 },
      });
    });

    it('describes a faulty robot', async () => {
      await prisma.robotRuntimeState.update({
        where: {
          simulationRunId_robotId: {
            simulationRunId: runId,
            robotId: world.robotId('a'),
          },
        },
        data: { mode: 'FAULTY' },
      });

      expect(await getRobot('a')).toMatchObject({
        mode: 'FAULTY',
        status: 'FAULTY',
        phase: 'TO_PICKUP',
      });
    });

    it('shows live positions while the warehouse keeps the saved ones', async () => {
      await tickTimes(2);

      const response = await owner
        .get(`/warehouses/${world.warehouseId}`)
        .expect(200);
      const { robots } = response.body as {
        robots: { id: string; x: number; y: number }[];
      };

      expect(robots.find(({ id }) => id === world.robotId('a'))).toMatchObject({
        x: 0,
        y: 0,
      });
      expect(await getRobot('a')).toMatchObject({ position: { x: 2, y: 0 } });
    });

    it('keeps the last position of a stopped run', async () => {
      await tickTimes(2);
      await commandRun(owner, runId, 'stop');

      expect(await getRobot('a')).toMatchObject({
        position: { x: 2, y: 0 },
        updatedTick: 2,
      });
    });

    it('does not mix up the robots of two runs', async () => {
      await tickTimes(2);
      await commandRun(owner, runId, 'stop');
      const oldRunId = runId;
      runId = (await startRun(owner, world.warehouseId)).id;
      await tickTimes(1);

      expect(await getRobot('a')).toMatchObject({ position: { x: 3, y: 0 } });
      runId = oldRunId;
      expect(await getRobot('a')).toMatchObject({ position: { x: 2, y: 0 } });
    });
  });

  describe('robot list', () => {
    it('returns every robot ordered by id', async () => {
      const items = await getRobots();

      expect(items.map(({ name }) => name)).toEqual(['a', 'b', 'c']);
      expect(items[0]).toEqual(await getRobot('a'));
    });

    it.each([
      ['FREE', ['c']],
      ['BUSY', ['a']],
      ['WAITING', ['b']],
      ['FAULTY', []],
    ])('filters by %s', async (status, names) => {
      await tickTimes(2);

      const items = await getRobots(`?status=${status}`);

      expect(items.map(({ name }) => name)).toEqual(names);
    });

    it.each(['?status=IDLE', '?status=', '?limit=1'])(
      'rejects %s',
      async (query) => {
        await owner.get(`${robotsPath()}${query}`).expect(400);
      },
    );
  });

  describe('robot route', () => {
    it('returns the active route with its progress', async () => {
      await tickTimes(2);

      const route = await getRoute('a');

      const assignment = await prisma.taskAssignment.findFirstOrThrow({
        where: { simulationRunId: runId, robotId: world.robotId('a') },
      });
      expect(route).toEqual({
        id: expect.any(String) as string,
        robotId: world.robotId('a'),
        assignmentId: assignment.id,
        target: { x: 4, y: 0 },
        currentStep: 2,
        algorithm: 'BFS',
        status: 'ACTIVE',
        createdTick: 1,
        steps: [0, 1, 2, 3, 4].map((x) => ({ stepNumber: x, x, y: 0 })),
      });
      expect(route.steps[route.currentStep]).toMatchObject(
        (await getRobot('a')).position,
      );
    });

    it('returns only the new route after a detour', async () => {
      await tickTimes(2);
      const { id: oldId } = await getRoute('b');
      await prisma.obstacle.deleteMany({
        where: { warehouseId: world.warehouseId },
      });
      await tickTimes(3);

      const route = await getRoute('b');

      expect(route.id).not.toBe(oldId);
      expect(route).toMatchObject({ status: 'ACTIVE', createdTick: 5 });
      expect(route.steps[0]).toEqual({ stepNumber: 0, x: 1, y: 2 });
    });

    it.each([
      ['before the first tick', 'a', () => Promise.resolve()],
      ['for a robot without a task', 'c', () => tickTimes(1)],
      ['after the arrival', 'a', () => tickTimes(5)],
      [
        'after the stop',
        'a',
        async () => {
          await tickTimes(1);
          await commandRun(owner, runId, 'stop');
        },
      ],
    ] as const)('has none %s', async (_name, letter, prepare) => {
      await prepare();

      await owner.get(routePath(letter)).expect(404, {
        statusCode: 404,
        message: 'Робот не найден или у него нет активного маршрута.',
      });
    });
  });

  describe('access', () => {
    const paths = [
      ['the list', robotsPath],
      ['a robot', () => robotPath('a')],
      ['a route', () => routePath('a')],
    ] as const;

    beforeEach(() => tickTimes(1));

    it.each(paths)('%s requires a session', async (_name, path) => {
      await request(app.getHttpServer()).get(path()).expect(401);
    });

    it.each(paths)('%s is hidden from a stranger', async (_name, path) => {
      await owner.get(path()).expect(200);

      const foreign = await other.get(path()).expect(404);
      const ownRunId = runId;
      runId = randomUUID();
      const missing = await other.get(path()).expect(404);
      runId = ownRunId;

      expect(foreign.body).toEqual(missing.body);
    });

    it('does not find a robot of another run', async () => {
      const ownWorld = world;
      world = await createMapWorld(prisma, ownerId, rows);

      await owner.get(robotPath('a')).expect(404, {
        statusCode: 404,
        message: 'Робот не найден.',
      });
      await owner.get(routePath('a')).expect(404);
      world = ownWorld;
    });

    it.each([
      ['a run id', () => '/simulation-runs/x/robots'],
      ['a robot id', () => `${robotsPath()}/x`],
      ['a robot id of a route', () => `${robotsPath()}/x/route`],
    ])('rejects a malformed %s', async (_name, path) => {
      await owner.get(path()).expect(400);
    });
  });
});
