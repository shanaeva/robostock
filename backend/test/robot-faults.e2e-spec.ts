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
import { SimulationRecoveryService } from '../src/modules/simulation/simulation-recovery.service.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createRandom } from './engine-fixture.js';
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

type Command = 'breakdown' | 'recovery';

describe('Robot breakdown and recovery', () => {
  const ownerEmail = 'faults-owner@example.com';
  const otherEmail = 'faults-other@example.com';
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: MapWorld;
  let runId: string;
  let taskId: string;

  const pathOf = (command: Command, letter = 'a') =>
    `/simulation-runs/${runId}/robots/${world.robotId(letter)}/${command}`;
  const send = (command: Command, letter = 'a', session = owner) =>
    session.send('post', pathOf(command, letter));
  const tickTimes = async (count: number) => {
    for (let index = 0; index < count; index += 1) {
      await app
        .get(SimulationTickService)
        .tick({ runId, warehouseId: world.warehouseId, ownerId });
    }
  };
  const start = async () => {
    runId = (await startRun(owner, world.warehouseId)).id;
  };
  const findState = (letter = 'a') =>
    prisma.robotRuntimeState.findUniqueOrThrow({
      where: {
        simulationRunId_robotId: {
          simulationRunId: runId,
          robotId: world.robotId(letter),
        },
      },
    });
  const findRobot = () =>
    prisma.robot.findUniqueOrThrow({ where: { id: world.robotId('a') } });
  const findTask = () =>
    prisma.transportTask.findUniqueOrThrow({ where: { id: taskId } });
  const findAlerts = () =>
    prisma.alert.findMany({
      where: { simulationRunId: runId },
      orderBy: { createdAt: 'asc' },
    });
  const findEvents = async () =>
    (
      await prisma.simulationEvent.findMany({
        where: {
          simulationRunId: runId,
          eventType: { in: ['ROBOT_BREAKDOWN', 'ROBOT_RECOVERED'] },
        },
        orderBy: { sequence: 'asc' },
      })
    ).map(({ eventType, tick }) => [eventType, Number(tick)]);
  const openMap = async (rows: readonly string[]) => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
    world = await createMapWorld(prisma, ownerId, rows);
    const response = await owner
      .send(
        'post',
        `/warehouses/${world.warehouseId}/transport-tasks`,
        world.platforms,
      )
      .expect(201);
    taskId = (response.body as { id: string }).id;
    await start();
  };

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    await createUser(prisma, otherEmail);
    owner = await login(app, ownerEmail);
    other = await login(app, otherEmail);
  });

  beforeEach(() => openMap(['a.<...>', '.......']));

  afterEach(async () => {
    await prisma.$executeRaw`DROP FUNCTION IF EXISTS fail_fault CASCADE`;
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  it.each([
    [2, 'TO_PICKUP'],
    [5, 'LOADING'],
    [7, 'TO_DROPOFF'],
    [8, 'UNLOADING'],
  ])(
    'freezes a robot at tick %i (%s) and lets it finish afterwards',
    async (tick, phase) => {
      await tickTimes(tick);
      const before = await findState();
      expect(before.phase).toBe(phase);
      const robot = await findRobot();
      const task = await findTask();

      const response = await send('breakdown').expect(202);
      expect(response.body).toEqual({});
      await tickTimes(10);

      expect(await findState()).toMatchObject({
        x: before.x,
        y: before.y,
        phase,
        targetX: before.targetX,
        targetY: before.targetY,
        mode: 'FAULTY',
        waitReason: null,
        waitingSinceTick: null,
      });
      expect(await findRobot()).toEqual(robot);
      expect(await findTask()).toEqual(task);

      await send('recovery').expect(202);
      expect(await findState()).toMatchObject({ mode: 'ACTIVE', phase });
      await tickTimes(12);

      expect(await findTask()).toMatchObject({ status: 'COMPLETED' });
      const loads = await prisma.simulationEvent.count({
        where: { taskId, eventType: 'ROBOT_LOADED' },
      });
      expect(loads).toBe(1);
    },
  );

  it('records events and an alert that closes with the recovery', async () => {
    await tickTimes(3);
    await send('breakdown').expect(202);

    expect(await findAlerts()).toMatchObject([
      {
        robotId: world.robotId('a'),
        taskId,
        category: 'ROBOT_BREAKDOWN',
        severity: 'CRITICAL',
        status: 'OPEN',
        message: 'Робот «a» неисправен.',
        createdTick: 3n,
        resolvedAt: null,
      },
    ]);
    await tickTimes(2);
    await send('recovery').expect(202);

    expect(await findAlerts()).toMatchObject([
      { status: 'RESOLVED', resolvedAt: expect.any(Date) as Date },
    ]);
    expect(await findEvents()).toEqual([
      ['ROBOT_BREAKDOWN', 3],
      ['ROBOT_RECOVERED', 5],
    ]);
  });

  it('plans a new route after the recovery', async () => {
    await tickTimes(2);
    await send('breakdown').expect(202);
    await send('recovery').expect(202);
    await tickTimes(1);

    const routes = await prisma.route.findMany({
      where: { simulationRunId: runId },
      orderBy: { createdTick: 'asc' },
    });
    expect(routes).toMatchObject([
      { status: 'REPLACED', createdTick: 1n },
      { status: 'ACTIVE', createdTick: 3n, currentStep: 1 },
    ]);
  });

  it('leaves the route of another robot alone', async () => {
    await openMap(['a.<...>', '......b']);
    await tickTimes(2);
    const findRoute = () =>
      prisma.route.findFirstOrThrow({
        where: { simulationRunId: runId, robotId: world.robotId('b') },
      });
    const before = await findRoute();
    expect(before.status).toBe('ACTIVE');

    await send('breakdown', 'a').expect(202);
    await send('recovery', 'a').expect(202);

    expect(await findRoute()).toEqual(before);
  });

  it('can happen to a robot that waits', async () => {
    await openMap(['<a.b>', '##.##']);
    await tickTimes(1);
    await send('breakdown', 'b').expect(202);
    await tickTimes(6);
    expect(await findState('a')).toMatchObject({
      mode: 'WAITING',
      waitReason: 'FAULTY_ROBOT_BLOCKING',
    });

    await send('breakdown', 'a').expect(202);

    expect(await findState('a')).toMatchObject({
      mode: 'FAULTY',
      waitReason: null,
      waitingSinceTick: null,
    });
  });

  it('works while paused without moving anything', async () => {
    await tickTimes(3);
    await commandRun(owner, runId, 'pause');
    const { x, y } = await findState();

    await send('breakdown').expect(202);
    expect(await findState()).toMatchObject({ x, y, mode: 'FAULTY' });
    await send('recovery').expect(202);

    expect(await findState()).toMatchObject({ x, y, mode: 'ACTIVE' });
    expect(await findEvents()).toEqual([
      ['ROBOT_BREAKDOWN', 3],
      ['ROBOT_RECOVERED', 3],
    ]);
  });

  it('stays broken with its cargo through a stop and a new start', async () => {
    await tickTimes(6);
    await send('breakdown').expect(202);
    await commandRun(owner, runId, 'stop');
    expect(await findAlerts()).toMatchObject([{ status: 'RESOLVED' }]);

    await start();
    await tickTimes(3);

    expect(await findState()).toMatchObject({
      mode: 'FAULTY',
      phase: 'TO_DROPOFF',
      x: 3,
      y: 0,
    });
    expect(await findRobot()).toMatchObject({ carriedTaskId: taskId });
    expect(await findAlerts()).toMatchObject([
      { category: 'ROBOT_BREAKDOWN', status: 'OPEN', taskId, createdTick: 0n },
    ]);

    await send('recovery').expect(202);
    await tickTimes(12);
    expect(await findTask()).toMatchObject({ status: 'COMPLETED' });
    await commandRun(owner, runId, 'stop');
    await start();
    expect(await findState()).toMatchObject({ mode: 'ACTIVE' });
  });

  it('is not passed on to other robots or lost to other warehouses', async () => {
    await openMap(['a.<...>', '......b']);
    await send('breakdown', 'a').expect(202);
    await commandRun(owner, runId, 'stop');
    const neighbour = await createMapWorld(prisma, ownerId, ['c.']);
    const { id } = await startRun(owner, neighbour.warehouseId);
    await commandRun(owner, id, 'stop');

    await start();

    expect(await findState('a')).toMatchObject({ mode: 'FAULTY' });
    expect(await findState('b')).toMatchObject({ mode: 'ACTIVE' });
    expect(await findAlerts()).toMatchObject([
      { robotId: world.robotId('a'), category: 'ROBOT_BREAKDOWN' },
    ]);
  });

  it('stays broken with its cargo through a crash of the server', async () => {
    await tickTimes(6);
    await send('breakdown').expect(202);

    await app.get(SimulationRecoveryService).onApplicationBootstrap();

    await send('recovery').expect(409);
    expect(await findRobot()).toMatchObject({
      x: 3,
      y: 0,
      carriedTaskId: taskId,
    });
    expect(await findTask()).toMatchObject({
      status: 'IN_PROGRESS',
      assignedRobotId: world.robotId('a'),
    });
    expect(await findAlerts()).toMatchObject([{ status: 'RESOLVED' }]);
    await start();
    expect(await findState()).toMatchObject({
      mode: 'FAULTY',
      phase: 'TO_DROPOFF',
    });
    await send('recovery').expect(202);
    await tickTimes(12);
    expect(await findTask()).toMatchObject({ status: 'COMPLETED' });
  });

  it('gives no task to a broken robot', async () => {
    await send('breakdown').expect(202);
    await tickTimes(5);

    expect(await findTask()).toMatchObject({ status: 'QUEUED' });
    await send('recovery').expect(202);
    await tickTimes(1);
    expect(await findTask()).toMatchObject({ status: 'IN_PROGRESS' });
  });

  it('makes other robots drive around and never through it', async () => {
    await openMap(['.......', '.<.a..>', '.......', 'b......']);
    await send('breakdown', 'b').expect(202);
    const broken = await findState('b');
    await tickTimes(20);

    expect(await findState('b')).toEqual(broken);
    expect(await findTask()).toMatchObject({ status: 'COMPLETED' });
  });

  it('closes the alert of a robot it has blocked once it is repaired', async () => {
    await openMap(['<a.b>', '##.##']);
    await tickTimes(1);
    await send('breakdown', 'b').expect(202);
    await tickTimes(30);
    const blocked = (await findAlerts()).filter(
      ({ category }) => category === 'BLOCKED_BY_FAULTY_ROBOT',
    );
    expect(blocked).toMatchObject([
      { robotId: world.robotId('a'), status: 'OPEN' },
    ]);

    await send('recovery', 'b').expect(202);
    await tickTimes(30);

    expect(await findTask()).toMatchObject({ status: 'COMPLETED' });
    expect(
      (await findAlerts()).every(({ status }) => status === 'RESOLVED'),
    ).toBe(true);
  });

  it.each([
    ['recovery', 'a working robot', 'Робот исправен.'],
    ['breakdown', 'a broken robot', 'Робот уже неисправен.'],
  ] as const)('rejects %s of %s', async (command, _name, message) => {
    if (command === 'breakdown') {
      await send('breakdown').expect(202);
    }

    await send(command).expect(409, { statusCode: 409, message });
  });

  it.each(['breakdown', 'recovery'] as const)(
    'rejects %s after the stop',
    async (command) => {
      await commandRun(owner, runId, 'stop');

      await send(command).expect(409, {
        statusCode: 409,
        message: 'Симуляция остановлена.',
      });
    },
  );

  it.each([
    ['breakdown', 'robot_runtime_states', 'UPDATE'],
    ['breakdown', 'alerts', 'INSERT'],
    ['breakdown', 'simulation_events', 'INSERT'],
    ['recovery', 'routes', 'UPDATE'],
    ['recovery', 'simulation_events', 'INSERT'],
  ] as const)(
    'leaves nothing of a %s behind when %s fails to %s',
    async (command, table, operation) => {
      await tickTimes(2);

      if (command === 'recovery') {
        await send('breakdown').expect(202);
      }
      const snapshot = async () => [
        await findState(),
        await findAlerts(),
        await findEvents(),
        await prisma.route.findMany({ where: { simulationRunId: runId } }),
      ];
      const before = await snapshot();
      await prisma.$executeRawUnsafe(`
        CREATE FUNCTION fail_fault() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TRIGGER fail_fault AFTER ${operation} ON ${table}
        FOR EACH STATEMENT EXECUTE FUNCTION fail_fault()
      `);

      await send(command).expect(500);

      expect(await snapshot()).toEqual(before);
    },
  );

  it('is ordered with a simultaneous tick and stop', async () => {
    await tickTimes(2);
    const { x } = await findState();

    const [broken, ticked, stopped, late] = await queueOnWarehouse<unknown>(
      prisma,
      world.warehouseId,
      [
        () => send('breakdown'),
        () =>
          app
            .get(SimulationTickService)
            .tick({ runId, warehouseId: world.warehouseId, ownerId }),
        () => owner.send('post', `/simulation-runs/${runId}/stop`),
        () => send('recovery'),
      ],
    );

    expect(broken).toMatchObject({ status: 202 });
    expect(ticked).toBe(true);
    expect(stopped).toMatchObject({ status: 200 });
    expect(late).toMatchObject({ status: 409 });
    expect(await findState()).toMatchObject({ x, mode: 'FAULTY' });
  });

  it.each([1, 2, 3])(
    'loses nothing in a storm of commands (seed %i)',
    async (seed) => {
      await openMap([
        'a.......b',
        '.#.#.#.#.',
        '.<.....>.',
        '.#.#.#.#.',
        'c.......d',
      ]);
      const taskIds = [taskId];

      for (let count = 0; count < 7; count += 1) {
        const response = await owner
          .send(
            'post',
            `/warehouses/${world.warehouseId}/transport-tasks`,
            world.platforms,
          )
          .expect(201);
        taskIds.push((response.body as { id: string }).id);
      }
      const random = createRandom(seed);
      const letters = ['a', 'b', 'c', 'd'];
      const pick = (items: readonly string[]) =>
        items[random(items.length)] ?? '';
      const tickOnce = () =>
        app
          .get(SimulationTickService)
          .tick({ runId, warehouseId: world.warehouseId, ownerId });
      const command = () => {
        const commands = [
          () => send('breakdown', pick(letters)),
          () => send('recovery', pick(letters)),
          () => send('recovery', pick(letters)),
          () => owner.send('post', `/transport-tasks/${pick(taskIds)}/cancel`),
          () => owner.send('post', `/simulation-runs/${runId}/pause`),
          () => owner.send('post', `/simulation-runs/${runId}/resume`),
        ];

        return commands[random(random(4) === 0 ? 6 : 3)]?.();
      };
      const readWorld = async () => ({
        states: await prisma.robotRuntimeState.findMany({
          where: { simulationRunId: runId },
          include: { robot: { include: { assignedTask: true } } },
        }),
        tasks: await prisma.transportTask.findMany({
          where: { warehouseId: world.warehouseId },
          include: { assignments: true },
        }),
        breakdowns: await prisma.alert.findMany({
          where: {
            simulationRunId: runId,
            category: 'ROBOT_BREAKDOWN',
            status: 'OPEN',
          },
        }),
      });
      const checkWorld = async () => {
        const { states, tasks, breakdowns } = await readWorld();
        const cells = states.map(({ x, y }) => `${String(x)}:${String(y)}`);
        expect(new Set(cells).size).toBe(states.length);
        expect(breakdowns.map(({ robotId }) => robotId).sort()).toEqual(
          states
            .filter(({ mode }) => mode === 'FAULTY')
            .map(({ robotId }) => robotId)
            .sort(),
        );

        for (const { robot, phase } of states) {
          const isCarrying = phase === 'TO_DROPOFF' || phase === 'UNLOADING';
          expect(robot.assignedTask !== null).toBe(phase !== 'IDLE');
          expect(robot.carriedTaskId).toBe(
            isCarrying ? robot.assignedTask?.id : null,
          );
        }

        for (const { status, assignedRobotId, assignments } of tasks) {
          const isActive = status === 'IN_PROGRESS';
          expect(assignedRobotId !== null).toBe(isActive);
          expect(
            assignments.filter((item) => item.status === 'ACTIVE'),
          ).toHaveLength(isActive ? 1 : 0);

          if (status === 'CANCELLED') {
            expect(assignments).toEqual([]);
          }
        }
      };

      for (let round = 0; round < 60; round += 1) {
        await Promise.all([tickOnce(), command(), command()]);
        await checkWorld();
      }
      await owner.send('post', `/simulation-runs/${runId}/resume`);

      for (const letter of letters) {
        await send('recovery', letter);
      }
      await tickTimes(150);
      await checkWorld();

      const { states, tasks } = await readWorld();
      expect(
        tasks.every(({ status }) =>
          ['COMPLETED', 'CANCELLED'].includes(status),
        ),
      ).toBe(true);
      expect(tasks.some(({ status }) => status === 'COMPLETED')).toBe(true);
      expect(states.every(({ phase }) => phase === 'IDLE')).toBe(true);

      for (const { id, status } of tasks) {
        const events = await prisma.simulationEvent.groupBy({
          by: ['eventType'],
          where: {
            taskId: id,
            eventType: { in: ['ROBOT_LOADED', 'ROBOT_UNLOADED'] },
          },
          _count: true,
        });
        expect(events.map(({ _count }) => _count)).toEqual(
          status === 'COMPLETED' ? [1, 1] : [],
        );
      }
      expect(
        (await findAlerts()).filter(({ status }) => status === 'OPEN'),
      ).toEqual([]);
    },
    60_000,
  );

  it('is protected like every other command', async () => {
    await request(app.getHttpServer()).post(pathOf('breakdown')).expect(401);
    await owner.agent.post(pathOf('breakdown')).expect(403);
    await send('breakdown', 'a', other).expect(404);
    await owner
      .send(
        'post',
        `/simulation-runs/${runId}/robots/${randomUUID()}/breakdown`,
      )
      .expect(404);
    await owner
      .send('post', `/simulation-runs/${runId}/robots/x/breakdown`)
      .expect(400);

    expect(await findState()).toMatchObject({ mode: 'ACTIVE' });
  });
});
