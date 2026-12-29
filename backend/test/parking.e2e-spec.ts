import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { Grid } from '../src/modules/simulation/engine/grid.js';
import { robotStatesResponseSchema } from '../src/modules/simulation/simulation-robots.schemas.js';
import { SimulationFeedService } from '../src/modules/simulation/simulation-feed.service.js';
import { SimulationRecoveryService } from '../src/modules/simulation/simulation-recovery.service.js';
import { SimulationSnapshotService } from '../src/modules/simulation/simulation-snapshot.service.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import type { StreamEvent } from '../src/modules/simulation/stream-messages.js';
import { TransportTasksService } from '../src/modules/transport-tasks/transport-tasks.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  at,
  createRandom,
  EngineSimulation,
  makeRobot,
} from './engine-fixture.js';
import {
  commandRun,
  createMapWorld,
  createUser,
  login,
  queueOnWarehouse,
  requestStart,
  startTestApp,
  type MapWorld,
  type Session,
  type TestApp,
} from './simulation-fixture.js';

const SLOW_TICK_MS = 5000;
const DELAY = 6;

describe('Automatic parking', () => {
  const ownerEmail = 'parking-owner@example.com';
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let world: MapWorld;
  let runId: string;

  const start = async (tickDurationMs = SLOW_TICK_MS) => {
    const response = await requestStart(owner, world.warehouseId, {
      tickDurationMs,
    }).expect(201);
    runId = (response.body as { id: string }).id;
  };
  const open = async (rows: readonly string[], tickDurationMs?: number) => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
    world = await createMapWorld(prisma, ownerId, rows);
    await start(tickDurationMs);
  };
  const tick = () =>
    app
      .get(SimulationTickService)
      .tick({ runId, warehouseId: world.warehouseId, ownerId });
  const tickTimes = async (count: number) => {
    for (let index = 0; index < count; index += 1) {
      await tick();
    }
  };
  const createTask = async () =>
    (
      await app
        .get(TransportTasksService)
        .create(ownerId, world.warehouseId, world.platforms)
    ).id;
  const findTask = (id: string) =>
    prisma.transportTask.findUniqueOrThrow({ where: { id } });
  const findState = (letter = 'a') =>
    prisma.robotRuntimeState.findUniqueOrThrow({
      where: {
        simulationRunId_robotId: {
          simulationRunId: runId,
          robotId: world.robotId(letter),
        },
      },
    });
  const findRoutes = (letter = 'a') =>
    prisma.route.findMany({
      where: { simulationRunId: runId, robotId: world.robotId(letter) },
      orderBy: { createdTick: 'asc' },
    });
  const findRobots = async (query = '') =>
    robotStatesResponseSchema.parse(
      (await owner.get(`/simulation-runs/${runId}/robots${query}`).expect(200))
        .body,
    ).items;
  const findPhaseEvents = async () =>
    (
      await prisma.simulationEvent.findMany({
        where: { simulationRunId: runId, eventType: 'ROBOT_PHASE_CHANGED' },
        orderBy: { sequence: 'asc' },
      })
    ).map((event) => ({
      tick: Number(event.tick),
      robotId: event.robotId,
      taskId: event.taskId,
      payload: event.payload,
    }));
  const command = (name: 'breakdown' | 'recovery', letter = 'a') =>
    owner
      .send(
        'post',
        `/simulation-runs/${runId}/robots/${world.robotId(letter)}/${name}`,
      )
      .expect(202);
  const crash = () =>
    app.get(SimulationRecoveryService).onApplicationBootstrap();
  const interrupt = async (kind: string) => {
    await (kind === 'stop' ? commandRun(owner, runId, 'stop') : crash());
  };
  const countTrafficAlerts = () =>
    prisma.alert.count({
      where: { simulationRunId: runId, NOT: { category: 'ROBOT_BREAKDOWN' } },
    });

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    owner = await login(app, ownerEmail);
  });

  beforeEach(() => open(['a...+']));

  afterEach(async () => {
    await prisma.$executeRaw`DROP FUNCTION IF EXISTS fail_parking CASCADE`;
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  describe('after 30 seconds without work', () => {
    it.each([
      [500, 60],
      [5000, 6],
    ])(
      'sends a robot to the station at %i ms per tick',
      async (tickDurationMs, delay) => {
        await open(['a...+'], tickDurationMs);
        await tickTimes(delay - 1);
        expect(await findState()).toMatchObject({ phase: 'IDLE', x: 0 });

        await tick();

        expect(await findState()).toMatchObject({
          phase: 'RETURNING_TO_CHARGER',
          mode: 'ACTIVE',
          x: 1,
          targetX: 3,
          targetY: 0,
        });
        await tickTimes(2);
        const parked = await findState();
        expect(parked).toMatchObject({
          phase: 'PARKED',
          mode: 'ACTIVE',
          x: 3,
          targetX: null,
          targetY: null,
        });
        await tickTimes(delay * 2);
        expect(await findState()).toEqual(parked);
      },
      20_000,
    );

    it('shows the trip in the API', async () => {
      await tickTimes(DELAY);

      const robot = {
        robotId: world.robotId('a'),
        status: 'FREE',
        currentTaskId: null,
        carriedTaskId: null,
        hasCargo: false,
      };
      expect(await findRobots('?status=FREE')).toMatchObject([
        { ...robot, phase: 'RETURNING_TO_CHARGER', target: { x: 3, y: 0 } },
      ]);
      const path = `/simulation-runs/${runId}/robots/${world.robotId('a')}`;
      const route = await owner.get(`${path}/route`).expect(200);
      expect(route.body).toMatchObject({
        assignmentId: null,
        target: { x: 3, y: 0 },
        currentStep: 1,
        status: 'ACTIVE',
        steps: [0, 1, 2, 3].map((x) => ({ stepNumber: x, x, y: 0 })),
      });
      await tickTimes(2);

      expect(await findRobots('?status=FREE')).toMatchObject([
        { ...robot, phase: 'PARKED', target: null },
      ]);
      await owner.get(`${path}/route`).expect(404);
      expect(await findRoutes()).toMatchObject([{ status: 'COMPLETED' }]);
      expect(await findPhaseEvents()).toEqual([
        {
          tick: 6,
          robotId: world.robotId('a'),
          taskId: null,
          payload: { from: 'IDLE', to: 'RETURNING_TO_CHARGER' },
        },
        {
          tick: 8,
          robotId: world.robotId('a'),
          taskId: null,
          payload: { from: 'RETURNING_TO_CHARGER', to: 'PARKED' },
        },
      ]);
    });

    it('announces the trip and shows it to a client that reconnects', async () => {
      const events: StreamEvent[] = [];
      const stop = app
        .get(SimulationFeedService)
        .subscribe(runId, (update) => events.push(...update.events));
      const robotId = world.robotId('a');
      const state = {
        robotId,
        mode: 'ACTIVE',
        status: 'FREE',
        currentTaskId: null,
        carriedTaskId: null,
        hasCargo: false,
      };
      const onTrip = {
        ...state,
        phase: 'RETURNING_TO_CHARGER',
        target: { x: 3, y: 0 },
      };
      const parked = { ...state, phase: 'PARKED', target: null };
      const move = (tickNumber: number, from: number) => ({
        event: 'robot.moved',
        runId,
        robotId,
        tick: tickNumber,
        from: { x: from, y: 0 },
        to: { x: from + 1, y: 0 },
      });
      const findSnapshot = async () =>
        (await app.get(SimulationSnapshotService).load(runId)).robots;
      await tickTimes(DELAY + 1);
      expect(await findSnapshot()).toEqual([
        { ...onTrip, position: { x: 2, y: 0 } },
      ]);
      await tick();
      stop();

      expect(events).toEqual([
        move(6, 0),
        { event: 'robot.state_changed', runId, tick: 6, ...onTrip },
        move(7, 1),
        move(8, 2),
        { event: 'robot.state_changed', runId, tick: 8, ...parked },
      ]);
      expect(await findSnapshot()).toEqual([
        { ...parked, position: { x: 3, y: 0 } },
      ]);
    });

    it('counts from the end of a delivery', async () => {
      await open(['+......', '.a.<.>.', '.......']);
      const taskId = await createTask();

      while ((await findTask(taskId)).status !== 'COMPLETED') {
        await tick();
      }
      const delivered = await findState();
      await tickTimes(DELAY - 1);
      expect(await findState()).toEqual(delivered);

      await tick();

      expect(await findState()).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
      });
    });

    it('parks a robot that already stands next to a station', async () => {
      await open(['a..', '+..']);

      await tickTimes(DELAY);

      expect(await findState()).toMatchObject({ phase: 'PARKED', x: 0, y: 0 });
      expect(await findRoutes()).toEqual([]);
    });

    it.each([
      ['there is no station', ['a....']],
      ['the station is walled in', ['a.#+#']],
      ['the only cell is taken', ['ab+']],
    ])('waits quietly when %s', async (_name, rows) => {
      await open(rows);
      const before = await findState();

      await tickTimes(DELAY * 4);

      expect(await findState()).toEqual(before);
      expect(await findRoutes()).toEqual([]);
      expect(await countTrafficAlerts()).toBe(0);
    });
  });

  it('ignores the stations of other warehouses', async () => {
    await open(['a....']);
    await createMapWorld(prisma, ownerId, ['....+']);

    await tickTimes(DELAY);

    expect(await findState()).toMatchObject({ phase: 'IDLE', x: 0 });
  });

  describe('through pauses and restarts', () => {
    it('does not count the time of a pause', async () => {
      await tickTimes(DELAY - 1);
      await commandRun(owner, runId, 'pause');
      const before = await findState();

      await tickTimes(DELAY * 3);
      expect(await findState()).toEqual(before);

      await commandRun(owner, runId, 'resume');
      await tick();
      expect(await findState()).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
        x: 1,
      });
      await commandRun(owner, runId, 'pause');
      await tickTimes(3);
      expect(await findState()).toMatchObject({ x: 1 });
      await commandRun(owner, runId, 'resume');
      await tickTimes(2);
      expect(await findState()).toMatchObject({ phase: 'PARKED' });
    });

    it.each(['stop', 'crash'])(
      'starts over after a %s on the way',
      async (kind) => {
        await tickTimes(DELAY);

        await interrupt(kind);

        expect(await findRoutes()).toMatchObject([{ status: 'REPLACED' }]);
        expect(
          await prisma.robot.findUniqueOrThrow({
            where: { id: world.robotId('a') },
          }),
        ).toMatchObject({ x: 1, y: 0 });
        await start();
        expect(await findState()).toMatchObject({
          phase: 'IDLE',
          targetX: null,
          x: 1,
        });
        await tickTimes(DELAY - 1);
        expect(await findState()).toMatchObject({ phase: 'IDLE', x: 1 });
        await tickTimes(2);
        expect(await findState()).toMatchObject({ phase: 'PARKED', x: 3 });
      },
    );

    it('waits again in the next run even if it was parked', async () => {
      await tickTimes(DELAY + 2);
      await commandRun(owner, runId, 'stop');
      await start();

      expect(await findState()).toMatchObject({ phase: 'IDLE', x: 3 });
      await tickTimes(DELAY - 1);
      expect(await findState()).toMatchObject({ phase: 'IDLE' });
      await tick();
      expect(await findState()).toMatchObject({ phase: 'PARKED', x: 3 });
    });

    it.each(['stop', 'crash'])(
      'never parks a robot with cargo after a %s',
      async (kind) => {
        await open(['a.<...>.+', '.........']);
        const taskId = await createTask();
        await tickTimes(6);
        expect(await findState()).toMatchObject({ phase: 'TO_DROPOFF' });

        await interrupt(kind);
        await start();

        expect(await findState()).toMatchObject({ phase: 'TO_DROPOFF' });
        const phases = new Set<string>();

        while ((await findTask(taskId)).status !== 'COMPLETED') {
          await tick();
          phases.add((await findState()).phase);
        }
        expect([...phases]).toEqual(['TO_DROPOFF', 'UNLOADING', 'IDLE']);
        await tickTimes(DELAY + 10);
        expect(await findState()).toMatchObject({ phase: 'PARKED' });
      },
    );
  });

  describe('and new tasks', () => {
    const rows = ['a......+.', '<.......>', '.........'];

    it.each([
      ['RETURNING_TO_CHARGER', DELAY + 1, 'REPLACED'],
      ['PARKED', DELAY + 8, 'COMPLETED'],
    ])('gives a task to a robot that is %s', async (phase, ticks, status) => {
      await open(rows);
      await tickTimes(ticks);
      const before = await findState();
      expect(before.phase).toBe(phase);
      const taskId = await createTask();

      await tick();

      expect(await findTask(taskId)).toMatchObject({
        status: 'IN_PROGRESS',
        assignedRobotId: world.robotId('a'),
      });
      const after = await findState();
      expect(after).toMatchObject({ phase: 'TO_PICKUP', mode: 'ACTIVE' });
      expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBe(
        1,
      );
      expect(await findRoutes()).toMatchObject([
        { status, assignmentId: null },
        { status: 'ACTIVE', assignmentId: expect.any(String) as string },
      ]);
      expect((await findPhaseEvents()).at(-1)).toMatchObject({
        taskId,
        payload: { from: phase, to: 'TO_PICKUP' },
      });
      await tickTimes(40);
      expect(await findTask(taskId)).toMatchObject({ status: 'COMPLETED' });
      expect(await findState()).toMatchObject({ phase: 'PARKED' });
    });

    it('prefers a task that arrives when the wait ends', async () => {
      await open(rows);
      await tickTimes(DELAY - 1);
      await createTask();

      await tick();

      expect(await findState()).toMatchObject({ phase: 'TO_PICKUP' });
      expect(
        await prisma.route.count({
          where: { simulationRunId: runId, assignmentId: null },
        }),
      ).toBe(0);
    });

    it.each(['task first', 'tick first'])(
      'is decided by the order of a simultaneous request: %s',
      async (order) => {
        await open(rows);
        await tickTimes(DELAY - 1);
        const requests: (() => PromiseLike<unknown>)[] = [createTask, tick];
        const isTaskFirst = order === 'task first';

        await queueOnWarehouse(
          prisma,
          world.warehouseId,
          isTaskFirst ? requests : requests.toReversed(),
        );

        expect(await findState()).toMatchObject({
          phase: isTaskFirst ? 'TO_PICKUP' : 'RETURNING_TO_CHARGER',
        });
        await tick();
        expect(
          await prisma.transportTask.findFirstOrThrow({
            where: { warehouseId: world.warehouseId },
          }),
        ).toMatchObject({
          status: 'IN_PROGRESS',
          assignedRobotId: world.robotId('a'),
        });
      },
    );

    it('gives up a cell that a new delivery needs', async () => {
      await open(['a....', '...+.', '....#']);
      await tickTimes(DELAY);
      expect(await findState()).toMatchObject({ x: 1, targetX: 3, targetY: 0 });
      await prisma.transportTask.create({
        data: {
          warehouseId: world.warehouseId,
          pickupX: 3,
          pickupY: 0,
          dropoffX: 4,
          dropoffY: 2,
        },
      });

      await tick();

      expect(await findState()).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
        targetX: 2,
        targetY: 1,
      });
      expect(await findRoutes()).toMatchObject([
        { status: 'REPLACED', targetX: 3, targetY: 0 },
        { status: 'ACTIVE', targetX: 2, targetY: 1 },
      ]);
      await tick();
      expect(await findState()).toMatchObject({ phase: 'PARKED', x: 2, y: 1 });
      expect((await findPhaseEvents()).map(({ payload }) => payload)).toEqual([
        { from: 'IDLE', to: 'RETURNING_TO_CHARGER' },
        { from: 'RETURNING_TO_CHARGER', to: 'PARKED' },
      ]);
    });

    it('gives up its trip without touching the route of a delivery', async () => {
      await open([
        'a....#####',
        '...+.#####',
        '....######',
        '#<######>#',
        'b.........',
      ]);
      const taskId = await createTask();
      await tickTimes(DELAY);
      await prisma.transportTask.create({
        data: {
          warehouseId: world.warehouseId,
          pickupX: 3,
          pickupY: 0,
          dropoffX: 4,
          dropoffY: 2,
        },
      });

      await tick();

      expect(await findRoutes('a')).toMatchObject([
        { status: 'REPLACED', assignmentId: null },
        { status: 'ACTIVE', assignmentId: null },
      ]);
      expect((await findRoutes('b')).at(-1)).toMatchObject({
        status: 'ACTIVE',
        assignmentId: expect.any(String) as string,
      });
      await tickTimes(DELAY);
      expect(await findTask(taskId)).toMatchObject({ status: 'COMPLETED' });
    });

    it('clears the way of a delivery', async () => {
      await open(['#<##>#', 'b...a+', '####.#']);
      await tickTimes(DELAY);
      expect(await findState('a')).toMatchObject({ phase: 'PARKED', x: 4 });
      expect(await findState('b')).toMatchObject({ phase: 'IDLE', x: 0 });
      const taskId = await createTask();

      while ((await findTask(taskId)).status !== 'COMPLETED') {
        await tick();
      }

      expect(await findTask(taskId)).toMatchObject({
        dropoffX: 4,
        dropoffY: 1,
      });
      expect(await findState('a')).toMatchObject({ phase: 'IDLE', x: 4, y: 2 });
      await tickTimes(DELAY * 3);
      expect(await findState('b')).toMatchObject({ phase: 'PARKED', x: 4 });
      expect(await findState('a')).toMatchObject({ phase: 'IDLE', y: 2 });
    });
  });

  describe('of several robots', () => {
    it('never gives one cell to two of them', async () => {
      await open(['a.c.b', '##.##', '##+##']);

      for (let count = 0; count < DELAY * 6; count += 1) {
        await tick();
        const states = await prisma.robotRuntimeState.findMany({
          where: {
            simulationRunId: runId,
            phase: { in: ['RETURNING_TO_CHARGER', 'PARKED'] },
          },
        });
        expect(states.length).toBeLessThanOrEqual(1);
      }
      expect(await countTrafficAlerts()).toBe(0);
    });

    it.each([1, 2, 3])(
      'saves exactly what the engine decides (seed %i)',
      async (seed) => {
        const random = createRandom(seed);
        const letters = ['a', 'b', 'c', 'd'];
        const rows = [
          '+.<...',
          'a..b..',
          '.##.#.',
          'c..d.+',
          '.#..#.',
          '...>..',
        ];
        await open(rows);
        const objects = rows.flatMap((row, y) =>
          row
            .split('')
            .flatMap((symbol, x) =>
              '#<>+'.includes(symbol) ? [at(x, y)] : [],
            ),
        );
        const stations = await prisma.station.findMany({
          where: { warehouseId: world.warehouseId },
          select: { x: true, y: true },
          orderBy: { id: 'asc' },
        });
        const engine = new EngineSimulation(
          new Grid(6, 6, objects),
          letters.map((letter) =>
            makeRobot(world.robotId(letter), world.find(letter)),
          ),
          { stations, parkingDelayTicks: DELAY },
        );
        const phases = new Set<string>();

        for (let count = 1; count <= 120; count += 1) {
          if (random(100) < 8) {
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
          engine.advanceDeliveries();

          for (const letter of letters) {
            const robot = engine.get(world.robotId(letter));
            phases.add(robot.phase);
            expect({
              count,
              letter,
              ...(await findState(letter)),
            }).toMatchObject({
              count,
              letter,
              ...robot.position,
              phase: robot.phase,
              targetX: robot.target?.x ?? null,
              targetY: robot.target?.y ?? null,
              mode: robot.mode,
              waitReason: robot.waitReason,
              updatedTick: BigInt(robot.updatedTick),
            });
          }
        }
        expect(phases).toContain('RETURNING_TO_CHARGER');
        expect(phases).toContain('PARKED');
        expect(
          await prisma.transportTask.count({
            where: { warehouseId: world.warehouseId, status: 'COMPLETED' },
          }),
        ).toBeGreaterThan(3);
      },
      60_000,
    );
  });

  describe('and breakdowns', () => {
    it.each([
      ['RETURNING_TO_CHARGER', DELAY],
      ['PARKED', DELAY + 2],
    ])('freezes a robot that is %s', async (phase, ticks) => {
      await tickTimes(ticks);
      await command('breakdown');
      const broken = await findState();
      expect(broken).toMatchObject({ phase, mode: 'FAULTY' });

      await tickTimes(DELAY * 3);
      expect(await findState()).toEqual(broken);

      await command('recovery');
      await tickTimes(3);
      expect(await findState()).toMatchObject({
        phase: 'PARKED',
        mode: 'ACTIVE',
        x: 3,
      });
      expect(
        (await findRoutes()).every(({ status }) => status !== 'ACTIVE'),
      ).toBe(true);
    });

    it('waits the whole time again after a repair', async () => {
      await tickTimes(4);
      await command('breakdown');
      await tickTimes(DELAY * 2);
      expect(await findState()).toMatchObject({ phase: 'IDLE', x: 0 });
      await command('recovery');

      await tickTimes(DELAY - 1);
      expect(await findState()).toMatchObject({ phase: 'IDLE' });
      await tick();
      expect(await findState()).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
      });
    });

    it('gives up when a broken robot closes the way', async () => {
      await open(['a.b...+']);
      await tickTimes(DELAY);
      expect(await findState('a')).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
        x: 1,
      });
      await command('breakdown', 'b');
      await tickTimes(12);
      expect(await findState('a')).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
        mode: 'WAITING',
        waitReason: 'FAULTY_ROBOT_BLOCKING',
        waitingSinceTick: 7n,
      });

      await tick();

      const idle = await findState('a');
      expect(idle).toMatchObject({
        phase: 'IDLE',
        mode: 'ACTIVE',
        waitReason: null,
        waitingSinceTick: null,
        targetX: null,
        x: 1,
        updatedTick: 19n,
      });
      expect(await findRoutes('a')).toMatchObject([{ status: 'REPLACED' }]);
      await tickTimes(DELAY * 4);
      expect(await findState('a')).toEqual(idle);
      expect(await countTrafficAlerts()).toBe(0);

      await command('recovery', 'b');
      await tickTimes(DELAY * 5);
      expect(await findState('b')).toMatchObject({ phase: 'PARKED', x: 5 });
    });
  });

  describe('when something fails', () => {
    it.each([
      ['routes', 'INSERT'],
      ['robot_runtime_states', 'UPDATE'],
      ['simulation_events', 'INSERT'],
      ['simulation_runs', 'UPDATE'],
    ])('leaves nothing behind (%s %s)', async (table, operation) => {
      await tickTimes(DELAY - 1);
      const snapshot = async () => [
        await findState(),
        await findRoutes(),
        await findPhaseEvents(),
      ];
      const before = await snapshot();
      const events: StreamEvent[] = [];
      const stop = app
        .get(SimulationFeedService)
        .subscribe(runId, (update) => events.push(...update.events));
      await prisma.$executeRawUnsafe(`
        CREATE FUNCTION fail_parking() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TRIGGER fail_parking AFTER ${operation} ON ${table}
        FOR EACH STATEMENT EXECUTE FUNCTION fail_parking()
      `);

      await expect(tick()).rejects.toThrow();

      expect(await snapshot()).toEqual(before);
      expect(events).toEqual([]);
      await prisma.$executeRaw`DROP FUNCTION fail_parking CASCADE`;
      await tick();
      stop();
      expect(await findState()).toMatchObject({
        phase: 'RETURNING_TO_CHARGER',
        x: 1,
      });
    });
  });
});
