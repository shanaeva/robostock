import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { expect, vi } from 'vitest';
import { configureApp } from '../src/configure-app.js';
import { hashPassword } from '../src/modules/auth/auth.crypto.js';
import { SimulationRunnerService } from '../src/modules/simulation/simulation-runner.service.js';
import { simulationRunSchema } from '../src/modules/simulation/simulation.schemas.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';

const PASSWORD = 'test-password-123';

export type TestApp = INestApplication<Server>;
export type Session = Awaited<ReturnType<typeof login>>;
export type World = Awaited<ReturnType<typeof createWorld>>;
export type RunCommand = 'pause' | 'resume' | 'stop';

export async function startTestApp({
  isTicking = false,
} = {}): Promise<TestApp> {
  process.env.AUTH_RATE_LIMIT_ENABLED = 'false';
  const { AppModule } = await import('../src/app.module.js');
  const builder = Test.createTestingModule({ imports: [AppModule] });

  if (!isTicking) {
    builder
      .overrideProvider(SimulationRunnerService)
      .useValue({ start: () => undefined });
  }
  const testingModule = await builder.compile();
  const app = testingModule.createNestApplication<TestApp>({ logger: false });
  configureApp(app);
  await app.listen(0, '127.0.0.1');

  return app;
}

export async function createUser(prisma: PrismaService, email: string) {
  return prisma.user.create({
    data: {
      email,
      name: 'Simulation user',
      passwordHash: await hashPassword(PASSWORD),
      verifiedAt: new Date(),
    },
  });
}

export async function login(app: TestApp, email: string) {
  const agent = request.agent(app.getHttpServer());
  const csrf = await agent.get('/auth/csrf').expect(200);
  const { csrfToken } = csrf.body as { csrfToken: string };
  const response = await agent
    .post('/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password: PASSWORD, rememberMe: false })
    .expect(200);

  return {
    agent,
    cookie: response
      .get('Set-Cookie')
      ?.map((cookie) => cookie.split(';')[0])
      .join('; '),
    get: (path: string) => agent.get(path),
    send: (method: 'post' | 'patch' | 'delete', path: string, body?: object) =>
      agent[method](path).set('X-CSRF-Token', csrfToken).send(body),
  };
}

export const requestStart = (
  session: Session,
  warehouseId: string,
  body?: object,
) => session.send('post', `/warehouses/${warehouseId}/simulation-runs`, body);

export const requestCommand = (
  session: Session,
  runId: string,
  command: RunCommand,
) => session.send('post', `/simulation-runs/${runId}/${command}`);

export async function startRun(session: Session, warehouseId: string) {
  const response = await requestStart(session, warehouseId).expect(201);

  return simulationRunSchema.parse(response.body);
}

export async function commandRun(
  session: Session,
  runId: string,
  command: RunCommand,
) {
  const response = await requestCommand(session, runId, command).expect(200);

  return simulationRunSchema.parse(response.body);
}

export async function createWorld(
  prisma: PrismaService,
  ownerId: string,
  name = 'Simulation warehouse',
) {
  const { id: warehouseId } = await prisma.warehouse.create({
    data: { ownerId, name, width: 20, height: 20 },
  });
  const station = await prisma.station.create({
    data: { warehouseId, name: 'Charger', direction: 'north', x: 5, y: 5 },
  });
  const obstacle = await prisma.obstacle.create({
    data: { warehouseId, x: 10, y: 10 },
  });
  const robot = await prisma.robot.create({
    data: { warehouseId, name: 'R-1', x: 5, y: 6 },
  });
  const secondRobot = await prisma.robot.create({
    data: { warehouseId, name: 'R-2', x: 5, y: 4 },
  });

  return {
    warehouseId,
    stationId: station.id,
    obstacleId: obstacle.id,
    robotId: robot.id,
    secondRobotId: secondRobot.id,
  };
}

export async function assignTask(
  prisma: PrismaService,
  { warehouseId, robotId }: Pick<World, 'warehouseId' | 'robotId'>,
  { loaded }: { loaded: boolean },
) {
  const task = await prisma.transportTask.create({
    data: {
      warehouseId,
      status: 'IN_PROGRESS',
      assignedRobotId: robotId,
      pickupX: 2,
      pickupY: 3,
      dropoffX: 15,
      dropoffY: 16,
    },
  });

  if (loaded) {
    await prisma.robot.update({
      where: { id: robotId },
      data: { carriedTaskId: task.id },
    });
  }

  return task;
}

export const driveRobot = (
  prisma: PrismaService,
  simulationRunId: string,
  robotId: string,
  x: number,
  y: number,
) =>
  prisma.robotRuntimeState.update({
    where: { simulationRunId_robotId: { simulationRunId, robotId } },
    data: { x, y },
  });

export const findRobot = (prisma: PrismaService, id: string) =>
  prisma.robot.findUniqueOrThrow({
    where: { id },
    select: { x: true, y: true, carriedTaskId: true },
  });

export const findState = (
  prisma: PrismaService,
  simulationRunId: string,
  robotId: string,
) =>
  prisma.robotRuntimeState.findUniqueOrThrow({
    where: { simulationRunId_robotId: { simulationRunId, robotId } },
    select: { x: true, y: true, phase: true, targetX: true, targetY: true },
  });

export const findEvents = (prisma: PrismaService, simulationRunId: string) =>
  prisma.simulationEvent.findMany({
    where: { simulationRunId },
    orderBy: { sequence: 'asc' },
    select: { eventType: true, tick: true, payload: true },
  });

export async function injectEventFailure(
  prisma: PrismaService,
  condition: string,
): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION fail_simulation_event() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER fail_simulation_event BEFORE INSERT ON simulation_events
    FOR EACH ROW WHEN (${condition}) EXECUTE FUNCTION fail_simulation_event()
  `);
}

export async function removeEventFailure(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`DROP FUNCTION IF EXISTS fail_simulation_event CASCADE`;
}

export async function queueOnWarehouse<T>(
  prisma: PrismaService,
  warehouseId: string,
  requests: readonly (() => PromiseLike<T>)[],
): Promise<T[]> {
  const pending: Promise<T>[] = [];
  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM warehouses WHERE id = ${warehouseId}::uuid FOR UPDATE
      `;
      for (const send of requests) {
        pending.push(Promise.resolve(send()));
        await vi.waitFor(
          async () => {
            const blocked = await prisma.$queryRaw<{ pid: number }[]>`
              SELECT pid FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
            `;
            expect(blocked).toHaveLength(pending.length);
          },
          { timeout: 2000 },
        );
      }
    },
    { timeout: 8000 },
  );

  return Promise.all(pending);
}

export type MapWorld = Awaited<ReturnType<typeof createMapWorld>>;

export async function createMapWorld(
  prisma: PrismaService,
  ownerId: string,
  rows: readonly string[],
  trips: Readonly<Record<string, string>> = {},
) {
  const idPrefix = randomUUID().slice(0, 24);
  const cells = rows.flatMap((row, y) =>
    row.split('').map((symbol, x) => ({ symbol, x, y })),
  );
  const pick = (symbol: string) =>
    cells
      .filter((cell) => cell.symbol === symbol)
      .map(({ x, y }) => ({ x, y }));
  const find = (symbol: string) => {
    const [cell] = pick(symbol);

    if (!cell) {
      throw new Error(`The map has no "${symbol}".`);
    }

    return cell;
  };
  const robotId = (letter: string) =>
    `${idPrefix}${letter.charCodeAt(0).toString(16).padStart(12, '0')}`;
  const letters = cells
    .map(({ symbol }) => symbol)
    .filter((symbol) => /[a-z]/.test(symbol));

  const { id: warehouseId } = await prisma.warehouse.create({
    data: {
      ownerId,
      name: idPrefix,
      width: rows[0]?.length ?? 0,
      height: rows.length,
      obstacles: { create: pick('#') },
      stations: {
        create: pick('+').map((cell) => ({
          ...cell,
          name: 'Charger',
          direction: 'north' as const,
        })),
      },
      platforms: {
        create: [
          ...pick('=').map((cell) => ({
            ...cell,
            kind: 'receiving' as const,
          })),
          ...pick('<').map((cell) => ({
            ...cell,
            id: robotId('<'),
            kind: 'receiving' as const,
          })),
          ...pick('>').map((cell) => ({
            ...cell,
            id: robotId('>'),
            kind: 'shipping' as const,
          })),
        ],
      },
      robots: {
        create: letters.map((letter) => ({
          id: robotId(letter),
          name: letter,
          ...find(letter),
        })),
      },
    },
  });
  const taskIds = new Map<string, string>();

  for (const [letter, symbol] of Object.entries(trips)) {
    const target = find(symbol);
    const { id } = await prisma.transportTask.create({
      data: {
        warehouseId,
        status: 'IN_PROGRESS',
        assignedRobotId: robotId(letter),
        pickupX: target.x,
        pickupY: target.y,
        dropoffX: find(letter).x,
        dropoffY: find(letter).y,
      },
    });
    taskIds.set(letter, id);
  }

  return {
    warehouseId,
    robotId,
    find,
    taskIds,
    platforms: {
      pickupPlatformId: robotId('<'),
      dropoffPlatformId: robotId('>'),
    },
  };
}
