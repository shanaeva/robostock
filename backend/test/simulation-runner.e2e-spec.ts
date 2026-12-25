import { setTimeout as sleep } from 'node:timers/promises';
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
import { PrismaService } from '../src/prisma/prisma.service.js';
import { at } from './engine-fixture.js';
import {
  commandRun,
  createMapWorld,
  createUser,
  findRobot,
  login,
  requestCommand,
  requestStart,
  startTestApp,
  type MapWorld,
  type Session,
  type TestApp,
} from './simulation-fixture.js';

describe('Simulation runner with PostgreSQL', () => {
  const ownerEmail = 'runner-owner@example.com';
  const tickDurationMs = 50;
  const quietMs = tickDurationMs * 6;
  const corridor = `a${'.'.repeat(198)}A`;
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let world: MapWorld;

  const boot = async () => {
    app = await startTestApp({ isTicking: true });
    prisma = app.get(PrismaService);
  };
  const start = async (warehouseId = world.warehouseId) => {
    const response = await requestStart(owner, warehouseId, {
      tickDurationMs,
    }).expect(201);

    return (response.body as { id: string }).id;
  };
  const findRun = (id: string) =>
    prisma.simulationRun.findUniqueOrThrow({ where: { id } });
  const findTick = async (id: string) =>
    Number((await findRun(id)).currentTick);
  const findPosition = async (simulationRunId: string, target = world) => {
    const robotId = target.robotId('a');
    const { x, y } = await prisma.robotRuntimeState.findUniqueOrThrow({
      where: { simulationRunId_robotId: { simulationRunId, robotId } },
    });

    return { x, y };
  };
  const waitForTick = (runId: string, tick: number) =>
    vi.waitFor(
      async () => {
        expect(await findTick(runId)).toBeGreaterThanOrEqual(tick);
      },
      { timeout: 5000, interval: 20 },
    );
  const expectNoTicks = async (runId: string) => {
    const before = await findTick(runId);
    await sleep(quietMs);
    expect(await findTick(runId)).toBe(before);
  };

  beforeAll(async () => {
    await boot();
    ownerId = (await createUser(prisma, ownerEmail)).id;
    owner = await login(app, ownerEmail);
  });

  beforeEach(async () => {
    world = await createMapWorld(prisma, ownerId, [corridor], { a: 'A' });
  });

  afterEach(async () => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  });

  it('drives a robot one cell per tick without any request', async () => {
    const runId = await start();

    await waitForTick(runId, 5);

    await commandRun(owner, runId, 'pause');
    expect(await findPosition(runId)).toEqual(at(await findTick(runId), 0));
  });

  it('keeps about the requested pace', async () => {
    const runId = await start();
    await waitForTick(runId, 1);
    const before = await findTick(runId);

    await sleep(tickDurationMs * 20);

    const ticks = (await findTick(runId)) - before;
    expect(ticks).toBeGreaterThanOrEqual(10);
    expect(ticks).toBeLessThanOrEqual(22);
  });

  it('drives a robot all the way and keeps ticking afterwards', async () => {
    const short = await createMapWorld(prisma, ownerId, ['a...A'], { a: 'A' });
    const runId = await start(short.warehouseId);

    await waitForTick(runId, 12);

    expect(await findPosition(runId, short)).toEqual(short.find('a'));
    expect(
      await prisma.route.findMany({
        where: { simulationRunId: runId },
        orderBy: { createdTick: 'asc' },
      }),
    ).toMatchObject([
      { status: 'COMPLETED', currentStep: 4, createdTick: 1n },
      { status: 'COMPLETED', currentStep: 4, createdTick: 6n },
    ]);
    expect(
      await prisma.transportTask.findUnique({
        where: { id: short.taskIds.get('a') ?? '' },
      }),
    ).toMatchObject({ status: 'COMPLETED' });
  });

  it('stops ticking on pause and continues on resume', async () => {
    const runId = await start();
    await waitForTick(runId, 3);

    const { currentTick: pausedAt } = await commandRun(owner, runId, 'pause');
    await expectNoTicks(runId);
    expect(await findTick(runId)).toBe(pausedAt);
    expect(await findPosition(runId)).toEqual(at(pausedAt, 0));

    const { currentTick: resumedAt } = await commandRun(owner, runId, 'resume');
    expect(resumedAt).toBe(pausedAt);
    await waitForTick(runId, pausedAt + 3);
    await commandRun(owner, runId, 'pause');
    expect(await findPosition(runId)).toEqual(at(await findTick(runId), 0));
    expect(
      await prisma.route.count({ where: { simulationRunId: runId } }),
    ).toBe(1);
  });

  it('does not tick faster after many pauses and resumes', async () => {
    const runId = await start();

    for (let count = 0; count < 10; count += 1) {
      await commandRun(owner, runId, 'pause');
      await commandRun(owner, runId, 'resume');
    }
    const before = await findTick(runId);
    await sleep(tickDurationMs * 10);

    expect((await findTick(runId)) - before).toBeLessThanOrEqual(12);
    expect(await findTick(runId)).toBeGreaterThan(before);
  });

  it('keeps ticking whenever a burst of commands ends in RUNNING', async () => {
    const runId = await start();

    for (let count = 0; count < 5; count += 1) {
      await Promise.all(
        (['pause', 'resume', 'pause', 'resume'] as const).map((command) =>
          requestCommand(owner, runId, command),
        ),
      );
      const { status } = await findRun(runId);

      if (status === 'PAUSED') {
        await commandRun(owner, runId, 'resume');
      }
      await waitForTick(runId, (await findTick(runId)) + 2);
    }
  });

  it('never ticks again after the stop', async () => {
    const runId = await start();
    await waitForTick(runId, 3);

    const { currentTick } = await commandRun(owner, runId, 'stop');

    const { x, y } = await findRobot(prisma, world.robotId('a'));
    expect({ x, y }).toEqual(at(currentTick, 0));
    await expectNoTicks(runId);
    expect(await findPosition(runId)).toEqual(at(currentTick, 0));
  });

  it('keeps every position through quick restarts', async () => {
    let position = 0;

    for (let count = 0; count < 6; count += 1) {
      const runId = await start();
      expect(await findPosition(runId)).toEqual(at(position, 0));
      await sleep(count * 37);
      const { currentTick } = await commandRun(owner, runId, 'stop');
      position += currentTick;

      expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
        x: position,
        y: 0,
      });
    }

    await sleep(quietMs);
    expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
      x: position,
    });
    expect(position).toBeGreaterThan(0);
  });

  it('does not undo an edit made right after the stop', async () => {
    const runId = await start();
    await waitForTick(runId, 2);
    await commandRun(owner, runId, 'stop');

    await owner
      .send('patch', `/warehouses/${world.warehouseId}/objects`, {
        changes: [
          {
            type: 'move',
            objectType: 'robot',
            objectId: world.robotId('a'),
            x: 100,
            y: 0,
          },
        ],
      })
      .expect(204);
    await sleep(quietMs);

    expect(await findRobot(prisma, world.robotId('a'))).toMatchObject({
      x: 100,
      y: 0,
    });
  });

  it('rejects an edit while ticking', async () => {
    const runId = await start();
    await waitForTick(runId, 1);

    await owner
      .send('patch', `/warehouses/${world.warehouseId}/objects`, {
        changes: [
          {
            type: 'move',
            objectType: 'robot',
            objectId: world.robotId('a'),
            x: 100,
            y: 0,
          },
        ],
      })
      .expect(409);
    await waitForTick(runId, (await findTick(runId)) + 2);
  });

  it('runs two warehouses independently', async () => {
    const second = await createMapWorld(prisma, ownerId, [corridor], {
      a: 'A',
    });
    const [firstRun, secondRun] = [
      await start(),
      await start(second.warehouseId),
    ];
    await Promise.all([waitForTick(firstRun, 3), waitForTick(secondRun, 3)]);

    await commandRun(owner, firstRun, 'pause');
    const pausedAt = await findTick(firstRun);
    await waitForTick(secondRun, (await findTick(secondRun)) + 3);

    expect(await findTick(firstRun)).toBe(pausedAt);
  });

  it('retries after a database failure without losing or repeating a step', async () => {
    const runId = await start();
    await waitForTick(runId, 2);
    await prisma.$executeRaw`
      CREATE FUNCTION fail_run() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
    `;
    await prisma.$executeRaw`
      CREATE TRIGGER fail_run BEFORE UPDATE ON simulation_runs
      FOR EACH ROW EXECUTE FUNCTION fail_run()
    `;

    try {
      const failedAt = await findTick(runId);
      await expectNoTicks(runId);
      expect(await findPosition(runId)).toEqual(at(failedAt, 0));
      expect(await findRun(runId)).toMatchObject({ status: 'RUNNING' });
    } finally {
      await prisma.$executeRaw`DROP FUNCTION fail_run CASCADE`;
    }

    await waitForTick(runId, (await findTick(runId)) + 3);
    await commandRun(owner, runId, 'pause');
    expect(await findPosition(runId)).toEqual(at(await findTick(runId), 0));
  });

  it('stops quietly when the warehouse disappears', async () => {
    const runId = await start();
    await waitForTick(runId, 1);

    await prisma.warehouse.delete({ where: { id: world.warehouseId } });
    await sleep(quietMs);

    expect(
      await prisma.simulationRun.findUnique({ where: { id: runId } }),
    ).toBe(null);
  });

  it('shuts down while ticking and keeps the committed position', async () => {
    const runId = await start();
    await waitForTick(runId, 3);

    await app.close();
    await boot();
    owner = await login(app, ownerEmail);

    const run = await findRun(runId);
    const { x, y } = await findRobot(prisma, world.robotId('a'));
    expect(run.status).toBe('STOPPED');
    expect({ x, y }).toEqual(at(Number(run.currentTick), 0));
    expect(await findPosition(runId)).toEqual({ x, y });
    await expectNoTicks(runId);

    const nextRunId = await start();
    expect(await findPosition(nextRunId)).toEqual({ x, y });
    await waitForTick(nextRunId, 2);
  });
});
