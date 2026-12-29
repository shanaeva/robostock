import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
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
import { WebSocket, type ClientOptions } from 'ws';
import { z } from 'zod';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { SimulationFeedService } from '../src/modules/simulation/simulation-feed.service.js';
import { SimulationSnapshotService } from '../src/modules/simulation/simulation-snapshot.service.js';
import { SimulationSocketService } from '../src/modules/simulation/simulation-socket.service.js';
import { SimulationTickService } from '../src/modules/simulation/simulation-tick.service.js';
import { TransportTasksService } from '../src/modules/transport-tasks/transport-tasks.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createRandom } from './engine-fixture.js';
import {
  commandRun,
  createMapWorld,
  createUser,
  login,
  requestStart,
  startRun,
  startTestApp,
  type MapWorld,
  type Session,
  type TestApp,
} from './simulation-fixture.js';

const cellSchema = z.strictObject({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
});
const cargoFields = {
  runId: z.uuid(),
  robotId: z.uuid(),
  taskId: z.uuid(),
  tick: z.number().int().min(1),
  position: cellSchema,
};
const stateFields = {
  phase: z.enum([
    'IDLE',
    'TO_PICKUP',
    'LOADING',
    'TO_DROPOFF',
    'UNLOADING',
    'RETURNING_TO_CHARGER',
    'PARKED',
  ]),
  mode: z.enum(['ACTIVE', 'WAITING', 'FAULTY']),
  status: z.enum(['FREE', 'BUSY', 'WAITING', 'FAULTY']),
  target: cellSchema.nullable(),
  currentTaskId: z.uuid().nullable(),
  carriedTaskId: z.uuid().nullable(),
  hasCargo: z.boolean(),
};
const messageSchema = z.discriminatedUnion('event', [
  z.strictObject({
    event: z.literal('simulation.snapshot'),
    runId: z.uuid(),
    tick: z.number().int().min(0),
    tickDurationMs: z.number().int().min(50).max(5000),
    robots: z.array(
      z.strictObject({
        robotId: z.uuid(),
        position: cellSchema,
        ...stateFields,
      }),
    ),
  }),
  z.strictObject({
    event: z.literal('robot.moved'),
    runId: z.uuid(),
    robotId: z.uuid(),
    tick: z.number().int().min(1),
    from: cellSchema,
    to: cellSchema,
  }),
  z.strictObject({
    event: z.literal('robot.loaded'),
    ...cargoFields,
    carriedTaskId: z.uuid(),
    hasCargo: z.literal(true),
    pickupPlatformId: z.uuid().optional(),
  }),
  z.strictObject({
    event: z.literal('robot.unloaded'),
    ...cargoFields,
    carriedTaskId: z.null(),
    hasCargo: z.literal(false),
    dropoffPlatformId: z.uuid().optional(),
  }),
  z.strictObject({
    event: z.literal('robot.state_changed'),
    runId: z.uuid(),
    robotId: z.uuid(),
    tick: z.number().int().min(0),
    ...stateFields,
  }),
]);

type Message = z.infer<typeof messageSchema>;

type StateChange = Extract<Message, { event: 'robot.state_changed' }>;

interface Stream {
  socket: WebSocket;
  all: Message[];
  messages: Message[];
  states: StateChange[];
  closed: Promise<number>;
}

const viewSchema = z.object({ position: cellSchema, ...stateFields });

type RobotView = z.infer<typeof viewSchema>;

const origin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

function toUrl(app: TestApp, path: string): string {
  const address = app.getHttpServer().address();

  if (typeof address !== 'object' || address === null) {
    throw new Error('The server is not listening.');
  }

  return `ws://127.0.0.1:${String(address.port)}${path}`;
}

function replay(messages: readonly Message[]): Map<string, RobotView> {
  const robots = new Map<string, RobotView>();
  let lastTick = -1;

  for (const message of messages) {
    if (message.event === 'simulation.snapshot') {
      lastTick = message.tick;
      robots.clear();

      for (const { robotId, ...view } of message.robots) {
        robots.set(robotId, view);
      }
    } else {
      expect(message.tick).toBeGreaterThanOrEqual(lastTick);
      lastTick = message.tick;
      const robot = robots.get(message.robotId);

      if (!robot) {
        throw new Error('An event of an unknown robot.');
      }

      if (message.event === 'robot.moved') {
        expect(robot.position).toEqual(message.from);
        robot.position = message.to;
      } else if (message.event === 'robot.state_changed') {
        const { phase, mode, status, target } = robot;
        const change = viewSchema.omit({ position: true }).parse(message);
        expect({ phase, mode, status, target }).not.toEqual({
          phase: change.phase,
          mode: change.mode,
          status: change.status,
          target: change.target,
        });
        Object.assign(robot, change);
      } else {
        expect(robot.position).toEqual(message.position);
        expect(robot.hasCargo).toBe(!message.hasCargo);
        robot.hasCargo = message.hasCargo;
        robot.carriedTaskId = message.carriedTaskId;
      }
    }
  }

  return robots;
}

describe('Simulation stream', () => {
  const ownerEmail = 'stream-owner@example.com';
  const otherEmail = 'stream-other@example.com';
  const streams: Stream[] = [];
  let app: TestApp;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let other: Session;
  let world: MapWorld;
  let runId: string;

  const open = (
    path: string,
    headers: ClientOptions['headers'],
    options: ClientOptions = {},
  ): Stream => {
    const socket = new WebSocket(toUrl(app, path), { headers, ...options });
    const all: Message[] = [];
    const messages: Message[] = [];
    const states: StateChange[] = [];
    socket.on('message', (data: Buffer) => {
      const message = messageSchema.parse(JSON.parse(data.toString()));
      all.push(message);

      if (message.event === 'robot.state_changed') {
        states.push(message);
      } else {
        messages.push(message);
      }
    });
    const closed = new Promise<number>((resolve) => {
      socket.on('close', resolve);
    });
    socket.on('error', () => undefined);
    const stream = { socket, all, messages, states, closed };
    streams.push(stream);

    return stream;
  };
  const credentials = () => ({ cookie: owner.cookie ?? '', origin });
  const connect = async (id = runId, options: ClientOptions = {}) => {
    const stream = open(`/ws/simulation-runs/${id}`, credentials(), options);
    await once(stream.socket, 'open');
    await waitForMessages(stream, 1);

    return stream;
  };
  const waitForMessages = ({ messages }: Stream, count: number) =>
    vi.waitFor(
      () => {
        expect(messages.length).toBeGreaterThanOrEqual(count);
      },
      { timeout: 3000, interval: 5 },
    );
  const flush = async ({ socket }: Stream) => {
    const ponged = once(socket, 'pong');
    socket.ping();
    await ponged;
  };
  const expectRefusal = async (
    status: number,
    path: string,
    headers: ClientOptions['headers'],
  ) => {
    const { socket } = open(path, headers);
    const refused = await new Promise<number | undefined>((resolve, reject) => {
      socket.on('unexpected-response', (clientRequest, response) => {
        resolve(response.statusCode);
        clientRequest.destroy();
      });
      socket.on('open', () => {
        reject(new Error('The connection was accepted.'));
      });
    });

    expect(refused).toBe(status);
  };
  const tickTimes = async (count: number) => {
    for (let index = 0; index < count; index += 1) {
      await app
        .get(SimulationTickService)
        .tick({ runId, warehouseId: world.warehouseId, ownerId });
    }
  };
  const createTask = async () =>
    (
      await app
        .get(TransportTasksService)
        .create(ownerId, world.warehouseId, world.platforms)
    ).id;
  const findViews = async (id = runId) => {
    const response = await owner
      .get(`/simulation-runs/${id}/robots`)
      .expect(200);
    const { items } = z
      .object({ items: z.array(viewSchema.extend({ robotId: z.uuid() })) })
      .parse(response.body);

    return new Map(items.map(({ robotId, ...view }) => [robotId, view]));
  };
  const boot = async (isTicking = false) => {
    app = await startTestApp({ isTicking });
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    await createUser(prisma, otherEmail);
    owner = await login(app, ownerEmail);
    other = await login(app, otherEmail);
  };
  const shutDown = async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app.close();
  };
  const closeStreams = async () => {
    for (const { socket, closed } of streams.splice(0)) {
      socket.terminate();
      await closed;
    }
  };

  describe('tick by tick', () => {
    beforeAll(() => boot());

    beforeEach(async () => {
      world = await createMapWorld(prisma, ownerId, ['a.<...>', '.......']);
      runId = (await startRun(owner, world.warehouseId)).id;
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await closeStreams();
      await prisma.$executeRaw`DROP FUNCTION IF EXISTS fail_stream CASCADE`;
      await prisma.warehouse.deleteMany({ where: { ownerId } });
    });

    afterAll(shutDown);

    describe('handshake', () => {
      const path = () => `/ws/simulation-runs/${runId}`;

      it.each([
        ['no origin', undefined],
        ['another origin', 'http://evil.example'],
        ['a lookalike origin', `${origin}.evil.example`],
        ['a null origin', 'null'],
      ])('refuses %s', async (_name, requestOrigin) => {
        await expectRefusal(403, path(), {
          cookie: owner.cookie ?? '',
          ...(requestOrigin !== undefined && { origin: requestOrigin }),
        });
      });

      it.each([
        ['no cookie', undefined],
        ['a made-up token', 'access_token=x.y.z'],
        ['a broken cookie', 'access_token=%'],
      ])('refuses %s', async (_name, cookie) => {
        await expectRefusal(401, path(), {
          origin,
          ...(cookie !== undefined && { cookie }),
        });
      });

      it('refuses a session that has ended', async () => {
        const session = await login(app, otherEmail);
        const cookie = session.cookie ?? '';
        await session.send('post', '/auth/logout').expect(200);

        await expectRefusal(401, path(), { origin, cookie });
      });

      it('does not tell a foreign run from a missing one', async () => {
        await expectRefusal(404, path(), {
          origin,
          cookie: other.cookie ?? '',
        });
        await expectRefusal(
          404,
          `/ws/simulation-runs/${randomUUID()}`,
          credentials(),
        );
      });

      it.each([
        [400, '/ws/simulation-runs/x'],
        [404, '/ws/simulation-runs/'],
        [404, '/ws/simulation-runs'],
        [404, '/ws'],
        [404, '/'],
        [404, '/socket.io/?transport=websocket'],
      ])('answers %i to %s', async (status, unknownPath) => {
        await expectRefusal(status, unknownPath, credentials());
      });

      it('refuses an extra path after the run', async () => {
        await expectRefusal(404, `${path()}/events`, credentials());
      });

      it('answers 500 when the database fails', async () => {
        vi.spyOn(prisma.simulationRun, 'findFirst').mockRejectedValueOnce(
          new Error('database'),
        );

        await expectRefusal(500, path(), credentials());
      });

      it('accepts a query and an uppercase id', async () => {
        for (const url of [
          `${path()}?x=1`,
          `/ws/simulation-runs/${runId.toUpperCase()}`,
        ]) {
          const stream = open(url, credentials());
          await waitForMessages(stream, 1);
          expect(stream.messages[0]).toMatchObject({ runId });
        }
      });

      it('leaves ordinary requests alone', async () => {
        await request(app.getHttpServer()).get(path()).expect(404);
        await owner.get(`/simulation-runs/${runId}`).expect(200);
      });

      it('leaves requests for another protocol alone', async () => {
        await request(app.getHttpServer())
          .get('/health')
          .set({ Connection: 'Upgrade', Upgrade: 'h2c' })
          .expect(200);
      });
    });

    describe('snapshot', () => {
      it('describes every robot as soon as a client connects', async () => {
        await prisma.warehouse.deleteMany({ where: { ownerId } });
        world = await createMapWorld(prisma, ownerId, ['b.<...>', 'a......']);
        runId = (await startRun(owner, world.warehouseId)).id;

        const { messages } = await connect();

        expect(messages).toEqual([
          {
            event: 'simulation.snapshot',
            runId,
            tick: 0,
            tickDurationMs: 500,
            robots: ['a', 'b'].map((letter) => ({
              robotId: world.robotId(letter),
              position: world.find(letter),
              phase: 'IDLE',
              mode: 'ACTIVE',
              status: 'FREE',
              target: null,
              currentTaskId: null,
              carriedTaskId: null,
              hasCargo: false,
            })),
          },
        ]);
      });

      it.each([
        [2, 'TO_PICKUP', false],
        [5, 'LOADING', false],
        [6, 'TO_DROPOFF', true],
      ] as const)(
        'shows the task and the cargo after tick %i',
        async (tick, phase, hasCargo) => {
          const taskId = await createTask();
          await tickTimes(tick);

          const { messages } = await connect();

          expect(messages).toMatchObject([
            {
              tick,
              robots: [
                {
                  phase,
                  hasCargo,
                  currentTaskId: taskId,
                  carriedTaskId: hasCargo ? taskId : null,
                },
              ],
            },
          ]);
        },
      );

      it('continues with the cargo of the previous run', async () => {
        const taskId = await createTask();
        await tickTimes(6);
        await commandRun(owner, runId, 'stop');
        runId = (await startRun(owner, world.warehouseId)).id;

        const { messages } = await connect();

        expect(messages).toMatchObject([
          {
            runId,
            tick: 0,
            robots: [
              {
                position: { x: 3, y: 0 },
                phase: 'TO_DROPOFF',
                currentTaskId: taskId,
                carriedTaskId: taskId,
                hasCargo: true,
              },
            ],
          },
        ]);
      });

      it('closes the connection when it cannot be read', async () => {
        vi.spyOn(
          app.get(SimulationSnapshotService),
          'load',
        ).mockRejectedValueOnce(new Error('database'));
        const stream = open(`/ws/simulation-runs/${runId}`, credentials());

        expect(await stream.closed).toBe(1011);
        expect(stream.messages).toEqual([]);
        await expect(connect()).resolves.toBeDefined();
      });
    });

    describe('events', () => {
      it('tells a whole delivery in order', async () => {
        const taskId = await createTask();
        const stream = await connect();

        await tickTimes(12);
        await flush(stream);

        const robotId = world.robotId('a');
        const move = (tick: number, from: number[], to: number[]) => ({
          event: 'robot.moved',
          runId,
          robotId,
          tick,
          from: { x: from[0], y: from[1] },
          to: { x: to[0], y: to[1] },
        });
        expect(stream.messages.slice(1)).toEqual([
          move(1, [0, 0], [1, 0]),
          move(2, [1, 0], [1, 1]),
          move(3, [1, 1], [2, 1]),
          move(4, [2, 1], [3, 1]),
          move(5, [3, 1], [3, 0]),
          {
            event: 'robot.loaded',
            runId,
            robotId,
            taskId,
            tick: 6,
            position: { x: 3, y: 0 },
            carriedTaskId: taskId,
            hasCargo: true,
            pickupPlatformId: world.platforms.pickupPlatformId,
          },
          move(7, [3, 0], [4, 0]),
          move(8, [4, 0], [5, 0]),
          {
            event: 'robot.unloaded',
            runId,
            robotId,
            taskId,
            tick: 9,
            position: { x: 5, y: 0 },
            carriedTaskId: null,
            hasCargo: false,
            dropoffPlatformId: world.platforms.dropoffPlatformId,
          },
        ]);
        expect(replay(stream.all)).toEqual(await findViews());
      });

      it('leaves the platforms out for an old task', async () => {
        const id = await createTask();
        await prisma.transportTask.update({
          where: { id },
          data: { pickupPlatformId: null, dropoffPlatformId: null },
        });
        const stream = await connect();
        const { messages } = stream;

        await tickTimes(12);
        await flush(stream);

        const cargo = messages.filter(({ event }) =>
          ['robot.loaded', 'robot.unloaded'].includes(event),
        );
        expect(cargo).toHaveLength(2);
        expect(
          cargo.flatMap((message) =>
            Object.keys(message).filter((key) => key.endsWith('PlatformId')),
          ),
        ).toEqual([]);
      });

      it('sends the moves of a tick by robot id and cargo after them', async () => {
        await prisma.warehouse.deleteMany({ where: { ownerId } });
        world = await createMapWorld(
          prisma,
          ownerId,
          ['c..<...>', 'b......B', 'a......A', '.......C'],
          { a: 'A', b: 'B' },
        );
        runId = (await startRun(owner, world.warehouseId)).id;
        await createTask();
        const stream = await connect();

        await tickTimes(8);
        await flush(stream);

        const actions = stream.messages.filter(
          (message) => message.event !== 'simulation.snapshot',
        );
        const ticks = [...new Set(actions.map(({ tick }) => tick))];
        expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
        let mixedTicks = 0;

        for (const current of ticks) {
          const events = actions.filter(({ tick }) => tick === current);
          const names = events.map(({ event }) => event);
          const movers = events
            .filter(({ event }) => event === 'robot.moved')
            .map(({ robotId }) => robotId);
          expect(names.slice(0, movers.length)).toEqual(
            movers.map(() => 'robot.moved'),
          );
          expect(movers).toEqual([...movers].sort());
          mixedTicks +=
            names.length > movers.length && movers.length > 1 ? 1 : 0;
        }
        expect(mixedTicks).toBeGreaterThan(0);
        expect(replay(stream.all)).toEqual(await findViews());
      });

      it('reaches every client of the run and nobody else', async () => {
        const neighbour = await createMapWorld(prisma, ownerId, ['a..A'], {
          a: 'A',
        });
        const neighbourRun = (await startRun(owner, neighbour.warehouseId)).id;
        await createTask();
        const first = await connect();
        const second = await connect();
        const outsider = await connect(neighbourRun);

        await tickTimes(4);
        await Promise.all([first, second, outsider].map(flush));

        expect(first.messages).toHaveLength(5);
        expect(second.all).toEqual(first.all);
        expect(outsider.all.every(({ runId: id }) => id === neighbourRun)).toBe(
          true,
        );
        expect(outsider.all).toHaveLength(1);
      });

      it('tells every change of the state in a delivery', async () => {
        const taskId = await createTask();
        const stream = await connect();

        await tickTimes(12);
        await flush(stream);

        const pickup = { x: 3, y: 0 };
        const dropoff = { x: 5, y: 0 };
        const stateOf = (
          tick: number,
          phase: string,
          target: object | null,
          currentTaskId: string | null,
          carriedTaskId: string | null,
        ) => ({
          event: 'robot.state_changed',
          runId,
          robotId: world.robotId('a'),
          tick,
          phase,
          mode: 'ACTIVE',
          status: phase === 'IDLE' ? 'FREE' : 'BUSY',
          target,
          currentTaskId,
          carriedTaskId,
          hasCargo: carriedTaskId !== null,
        });
        expect(stream.states).toEqual([
          stateOf(1, 'TO_PICKUP', pickup, taskId, null),
          stateOf(5, 'LOADING', pickup, taskId, null),
          stateOf(6, 'TO_DROPOFF', dropoff, taskId, taskId),
          stateOf(8, 'UNLOADING', dropoff, taskId, taskId),
          stateOf(9, 'IDLE', null, null, null),
        ]);
        const names = stream.all.map(
          ({ event, tick }) => `${event} ${String(tick)}`,
        );
        expect(names.slice(1, 3)).toEqual([
          'robot.moved 1',
          'robot.state_changed 1',
        ]);
        expect(names.slice(-2)).toEqual([
          'robot.unloaded 9',
          'robot.state_changed 9',
        ]);
      });

      it('tells when a robot waits and when it goes on', async () => {
        await prisma.warehouse.deleteMany({ where: { ownerId } });
        world = await createMapWorld(prisma, ownerId, ['ab.A', '....'], {
          a: 'A',
        });
        runId = (await startRun(owner, world.warehouseId)).id;
        const stream = await connect();

        await tickTimes(8);
        await flush(stream);

        expect(
          stream.states.map(({ mode, status }) => [mode, status]).slice(0, 2),
        ).toEqual([
          ['WAITING', 'WAITING'],
          ['ACTIVE', 'BUSY'],
        ]);
        expect(replay(stream.all)).toEqual(await findViews());
      });

      it('sends nothing for a tick in which nobody acts', async () => {
        const stream = await connect();

        await tickTimes(3);
        await flush(stream);

        expect(stream.messages).toHaveLength(1);
      });
    });

    describe('after the commit only', () => {
      const failAt = async (timing: string) => {
        await prisma.$executeRawUnsafe(`
          CREATE FUNCTION fail_stream() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
        `);
        await prisma.$executeRawUnsafe(`
          CREATE CONSTRAINT TRIGGER fail_stream AFTER UPDATE ON simulation_runs
          DEFERRABLE INITIALLY ${timing}
          FOR EACH ROW EXECUTE FUNCTION fail_stream()
        `);
      };

      it.each(['IMMEDIATE', 'DEFERRED'])(
        'sends nothing of a tick that fails (%s)',
        async (timing) => {
          await createTask();
          const stream = await connect();
          await tickTimes(2);
          await failAt(timing);

          await expect(tickTimes(1)).rejects.toThrow();
          await flush(stream);
          expect(stream.messages).toHaveLength(3);

          await prisma.$executeRaw`DROP FUNCTION fail_stream CASCADE`;
          await tickTimes(10);
          await flush(stream);
          expect(
            stream.messages.filter(
              ({ event }) => event === 'simulation.snapshot',
            ),
          ).toHaveLength(1);
          expect(stream.messages[3]).toMatchObject({ tick: 3 });
          expect(replay(stream.all)).toEqual(await findViews());
        },
      );

      it('never runs ahead of the database', async () => {
        await createTask();
        const stream = await connect();
        const savedTicks: Promise<[number, number]>[] = [];
        stream.socket.on('message', (data: Buffer) => {
          const { tick } = messageSchema.parse(JSON.parse(data.toString()));
          savedTicks.push(
            prisma.simulationRun
              .findUniqueOrThrow({ where: { id: runId } })
              .then(({ currentTick }) => [tick, Number(currentTick)]),
          );
        });

        await tickTimes(9);
        await flush(stream);

        expect(savedTicks).toHaveLength(stream.all.length - 1);
        expect(stream.states.length).toBeGreaterThan(0);
        for (const [sent, saved] of await Promise.all(savedTicks)) {
          expect(saved).toBeGreaterThanOrEqual(sent);
        }
      });
    });

    describe('commands', () => {
      it('is silent in a pause and continues without a new snapshot', async () => {
        await createTask();
        const stream = await connect();
        await tickTimes(2);
        await commandRun(owner, runId, 'pause');

        await tickTimes(5);
        await flush(stream);
        expect(stream.messages).toHaveLength(3);

        await commandRun(owner, runId, 'resume');
        await tickTimes(1);
        await flush(stream);
        expect(stream.messages.map(({ event, tick }) => [event, tick])).toEqual(
          [
            ['simulation.snapshot', 0],
            ['robot.moved', 1],
            ['robot.moved', 2],
            ['robot.moved', 3],
          ],
        );
      });

      it('is silent after a stop but stays available', async () => {
        await createTask();
        const stream = await connect();
        await tickTimes(2);
        await commandRun(owner, runId, 'stop');

        await tickTimes(5);
        await flush(stream);
        expect(stream.messages).toHaveLength(3);

        const late = await connect();
        expect(late.messages).toMatchObject([
          { tick: 2, robots: [{ position: { x: 1, y: 1 } }] },
        ]);
      });

      it.each(['RUNNING', 'PAUSED'])(
        'tells about a breakdown and a repair at once (%s)',
        async (status) => {
          const taskId = await createTask();
          const stream = await connect();
          await tickTimes(2);

          if (status === 'PAUSED') {
            await commandRun(owner, runId, 'pause');
          }
          await flush(stream);
          const before = stream.states.length;
          const path = `/simulation-runs/${runId}/robots/${world.robotId('a')}`;

          await owner.send('post', `${path}/breakdown`).expect(202);
          await owner.send('post', `${path}/recovery`).expect(202);
          await flush(stream);

          const state = {
            event: 'robot.state_changed',
            runId,
            robotId: world.robotId('a'),
            tick: 2,
            phase: 'TO_PICKUP',
            target: { x: 3, y: 0 },
            currentTaskId: taskId,
            carriedTaskId: null,
            hasCargo: false,
          };
          expect(stream.states.slice(before)).toEqual([
            { ...state, mode: 'FAULTY', status: 'FAULTY' },
            { ...state, mode: 'ACTIVE', status: 'BUSY' },
          ]);
          expect(
            stream.all.filter(({ event }) => event === 'simulation.snapshot'),
          ).toHaveLength(1);
        },
      );

      it('says nothing of a breakdown that is not saved', async () => {
        const stream = await connect();
        await prisma.$executeRawUnsafe(`
          CREATE FUNCTION fail_stream() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$
        `);
        await prisma.$executeRawUnsafe(`
          CREATE CONSTRAINT TRIGGER fail_stream AFTER INSERT ON alerts
          DEFERRABLE INITIALLY DEFERRED
          FOR EACH ROW EXECUTE FUNCTION fail_stream()
        `);

        await owner
          .send(
            'post',
            `/simulation-runs/${runId}/robots/${world.robotId('a')}/breakdown`,
          )
          .expect(500);
        await flush(stream);

        expect(stream.all).toHaveLength(1);
      });

      it('shows a broken robot where it stands', async () => {
        await createTask();
        const stream = await connect();
        await tickTimes(2);
        const path = `/simulation-runs/${runId}/robots/${world.robotId('a')}`;
        await owner.send('post', `${path}/breakdown`).expect(202);

        await tickTimes(3);
        await flush(stream);
        expect(stream.messages).toHaveLength(3);

        await owner.send('post', `${path}/recovery`).expect(202);
        await tickTimes(10);
        await flush(stream);
        expect(replay(stream.all)).toEqual(await findViews());
        expect(stream.messages.at(-1)).toMatchObject({
          event: 'robot.unloaded',
        });
      });
    });

    describe('consistency', () => {
      const holdSnapshots = () => {
        const snapshots = app.get(SimulationSnapshotService);
        const load = snapshots.load.bind(snapshots);
        const signals = new EventEmitter();
        const released = once(signals, 'release');
        const requested = once(signals, 'request');
        const notice = () => signals.emit('request');

        return {
          requested,
          release: () => signals.emit('release'),
          before: () =>
            vi.spyOn(snapshots, 'load').mockImplementationOnce(async (id) => {
              notice();
              await released;

              return load(id);
            }),
          after: () =>
            vi.spyOn(snapshots, 'load').mockImplementationOnce(async (id) => {
              const snapshot = await load(id);
              notice();
              await released;

              return snapshot;
            }),
        };
      };

      it.each([
        ['before', 3, [3]],
        ['after', 1, [1, 2, 3]],
      ] as const)(
        'joins a snapshot read %s other ticks with the events',
        async (moment, snapshotTick, ticks) => {
          await createTask();
          await tickTimes(1);
          const held = holdSnapshots();
          held[moment]();
          const stream = open(`/ws/simulation-runs/${runId}`, credentials());
          await held.requested;

          await tickTimes(2);
          held.release();
          await waitForMessages(stream, 1);
          await flush(stream);

          expect(stream.messages[0]).toMatchObject({
            event: 'simulation.snapshot',
            tick: snapshotTick,
          });
          expect(stream.messages.map(({ tick }) => tick)).toEqual(ticks);
          await tickTimes(1);
          await flush(stream);
          expect(replay(stream.all)).toEqual(await findViews());
        },
      );

      it('starts again from a snapshot after a missed tick', async () => {
        await createTask();
        const stream = await connect();
        await tickTimes(1);
        const feed = app.get(SimulationFeedService);
        const publish = vi
          .spyOn(feed, 'publish')
          .mockImplementationOnce(() => undefined);
        await tickTimes(2);
        publish.mockRestore();
        await waitForMessages(stream, 3);
        await tickTimes(8);
        await flush(stream);

        expect(stream.messages.slice(0, 4)).toMatchObject([
          { event: 'simulation.snapshot', tick: 0 },
          { event: 'robot.moved', tick: 1 },
          { event: 'simulation.snapshot', tick: 3 },
          { event: 'robot.moved', tick: 4 },
        ]);
        expect(replay(stream.all)).toEqual(await findViews());
      });

      it('gives a reconnecting client the present, not the past', async () => {
        await createTask();
        const first = await connect();
        await tickTimes(3);
        await flush(first);
        first.socket.close();
        await first.closed;
        await tickTimes(4);

        const second = await connect();
        await tickTimes(1);
        await flush(second);

        expect(second.messages).toMatchObject([
          {
            event: 'simulation.snapshot',
            tick: 7,
            robots: [{ hasCargo: true }],
          },
          { event: 'robot.moved', tick: 8 },
        ]);
        expect(first.messages).toHaveLength(4);
      });

      it('ignores a repeated tick', async () => {
        await createTask();
        const stream = await connect();
        const feed = app.get(SimulationFeedService);
        const publish = vi.spyOn(feed, 'publish');
        await tickTimes(2);

        for (const call of [...publish.mock.calls]) {
          feed.publish(...call);
        }
        await flush(stream);

        expect(stream.messages).toHaveLength(3);
      });
    });

    describe('connections', () => {
      const check = () => app.get(SimulationSocketService).checkClients();

      it('keeps a client that answers', async () => {
        const stream = await connect();

        for (let count = 0; count < 4; count += 1) {
          await check();
          await flush(stream);
        }

        expect(stream.socket.readyState).toBe(WebSocket.OPEN);
      });

      it('drops a client that does not answer', async () => {
        const { socket, closed } = await connect(runId, { autoPong: false });

        await check();
        expect(socket.readyState).toBe(WebSocket.OPEN);
        await check();

        expect(await closed).toBe(1006);
      });

      it.each([
        [
          'the user logs out',
          async (session: Session) => {
            await session.send('post', '/auth/logout').expect(200);
          },
        ],
        [
          'the warehouse is deleted',
          async () => {
            await prisma.warehouse.deleteMany({ where: { ownerId } });
          },
        ],
      ])('closes when %s', async (_name, change) => {
        const session = await login(app, ownerEmail);
        const stream = open(`/ws/simulation-runs/${runId}`, {
          origin,
          cookie: session.cookie ?? '',
        });
        await waitForMessages(stream, 1);
        await check();
        expect(stream.socket.readyState).toBe(WebSocket.OPEN);

        await change(session);
        await check();

        expect(await stream.closed).toBe(1008);
      });

      it('ignores what a client says', async () => {
        await createTask();
        const stream = await connect();
        stream.socket.send('{"event":"robot.moved"}');
        stream.socket.send('not json');

        await tickTimes(1);
        await flush(stream);

        expect(stream.messages).toHaveLength(2);
      });

      it('closes a client that sends too much', async () => {
        const stream = await connect();
        stream.socket.send('x'.repeat(1025));

        expect(await stream.closed).toBe(1009);
        await expect(connect()).resolves.toBeDefined();
      });

      it('drops a client that cannot keep up without hurting others', async () => {
        const slow = await connect();
        slow.socket.pause();
        const feed = app.get(SimulationFeedService);
        const events = Array.from({ length: 400 }, () => ({
          event: 'robot.moved' as const,
          runId,
          robotId: world.robotId('a'),
          tick: 1,
          from: { x: 0, y: 0 },
          to: { x: 0, y: 1 },
        }));

        for (let tick = 1; tick <= 200; tick += 1) {
          feed.publish(runId, { tick, events });
          await sleep(1);
        }
        slow.socket.resume();

        expect(await slow.closed).toBe(1006);
        await expect(connect()).resolves.toBeDefined();
      });

      it('forgets a client that has left', async () => {
        const leaving = await connect();
        const staying = await connect();
        leaving.socket.close();
        await leaving.closed;
        await flush(staying);
        const authenticate = vi.spyOn(app.get(AuthService), 'authenticate');

        await check();

        expect(authenticate).toHaveBeenCalledOnce();
      });

      it('stops listening when a client leaves', async () => {
        const feed = app.get(SimulationFeedService);
        const unsubscribe = vi.fn();
        const subscribe = feed.subscribe.bind(feed);
        vi.spyOn(feed, 'subscribe').mockImplementation((...args) => {
          const original = subscribe(...args);

          return () => {
            unsubscribe();
            original();
          };
        });
        const stream = await connect();
        expect(unsubscribe).not.toHaveBeenCalled();
        stream.socket.close();

        await vi.waitFor(() => {
          expect(unsubscribe).toHaveBeenCalledOnce();
        });
      });
    });
  });

  describe('shutdown', () => {
    afterAll(async () => {
      const restarted = await startTestApp();
      await restarted.get(PrismaService).user.deleteMany({
        where: { email: { in: [ownerEmail, otherEmail] } },
      });
      delete process.env.AUTH_RATE_LIMIT_ENABLED;
      await restarted.close();
    });

    it('tells the clients and does not wait for them', async () => {
      await boot();
      world = await createMapWorld(prisma, ownerId, ['a.']);
      runId = (await startRun(owner, world.warehouseId)).id;
      const { closed } = await connect();
      const stuck = await connect(runId, { autoPong: false });
      stuck.socket.pause();
      const startedAt = performance.now();

      await app.close();

      expect(performance.now() - startedAt).toBeLessThan(2000);
      expect(await closed).toBe(1001);
      stuck.socket.resume();
      await stuck.closed;
    });
  });

  describe('a running simulation', () => {
    const rows = [
      'a.......b',
      '.#.#.#.#.',
      '.<.....>.',
      '.#.#.#.#.',
      'c.......d',
    ];

    beforeAll(() => boot(true));

    beforeEach(async () => {
      world = await createMapWorld(prisma, ownerId, rows);

      for (let count = 0; count < 12; count += 1) {
        await createTask();
      }
      const response = await requestStart(owner, world.warehouseId, {
        tickDurationMs: 50,
      }).expect(201);
      runId = (response.body as { id: string }).id;
    });

    afterEach(async () => {
      await closeStreams();
      await prisma.warehouse.deleteMany({ where: { ownerId } });
    });

    afterAll(shutDown);

    it('looks the same to clients that join at any moment', async () => {
      const clients: Stream[] = [];

      for (let count = 0; count < 20; count += 1) {
        clients.push(await connect());
        await sleep(count * 4);
      }
      await commandRun(owner, runId, 'pause');
      await sleep(100);
      await Promise.all(clients.map(flush));

      const expected = await findViews();
      const ticksSeen = new Set<number>();

      for (const { all } of clients) {
        const [snapshot, ...events] = all;
        expect(snapshot?.event).toBe('simulation.snapshot');
        expect(
          events.every(({ event }) => event !== 'simulation.snapshot'),
        ).toBe(true);
        expect(replay(all)).toEqual(expected);
        ticksSeen.add(snapshot?.tick ?? -1);
      }
      expect(ticksSeen.size).toBeGreaterThan(5);
    });

    it('stays true through pauses, breakdowns, cancellations and a stop', async () => {
      const random = createRandom(7);
      const stream = await connect();
      const robotPath = `/simulation-runs/${runId}/robots/${world.robotId('a')}`;
      const queued = await prisma.transportTask.findMany({
        where: { warehouseId: world.warehouseId },
        orderBy: { createdAt: 'desc' },
        take: 4,
      });
      const commands: (() => PromiseLike<unknown>)[] = [
        () => owner.send('post', `/simulation-runs/${runId}/pause`),
        () => owner.send('post', `/simulation-runs/${runId}/resume`),
        () => owner.send('post', `${robotPath}/breakdown`),
        () => owner.send('post', `${robotPath}/recovery`),
        ...queued.map(
          ({ id }) =>
            () =>
              owner.send('post', `/transport-tasks/${id}/cancel`),
        ),
      ];

      for (let round = 0; round < 12; round += 1) {
        await Promise.all(
          commands.filter(() => random(5) < 2).map((send) => send()),
        );
        await sleep(60);
      }
      // The random rounds send pause with resume and breakdown with recovery
      // concurrently, so the run can end paused, or with robot a broken on the
      // only pickup cell, where it blocks every other robot. Bring both back to
      // a known working state and wait for real movement so the replay below
      // has something to check.
      await owner.send('post', `/simulation-runs/${runId}/pause`);
      await owner.send('post', `/simulation-runs/${runId}/resume`).expect(200);
      await owner.send('post', `${robotPath}/breakdown`);
      await owner.send('post', `${robotPath}/recovery`).expect(202);
      const resumedAt = stream.messages.length;
      await vi.waitFor(
        () => {
          const ticks = new Set(
            stream.messages.slice(resumedAt).map(({ tick }) => tick),
          );
          expect(ticks.size).toBeGreaterThanOrEqual(5);
          expect(stream.messages.length).toBeGreaterThan(10);
        },
        { timeout: 20_000, interval: 20 },
      );
      await owner.send('post', `/simulation-runs/${runId}/stop`).expect(200);
      await sleep(100);
      await flush(stream);

      expect(stream.messages.length).toBeGreaterThan(10);
      expect(replay(stream.all)).toEqual(await findViews());
      const run = await prisma.simulationRun.findUniqueOrThrow({
        where: { id: runId },
      });
      expect(stream.messages.at(-1)?.tick).toBeLessThanOrEqual(
        Number(run.currentTick),
      );
    }, 30_000);

    it('does not slow down for its audience', async () => {
      const clients = await Promise.all(
        Array.from({ length: 30 }, () => connect()),
      );
      const before = await prisma.simulationRun.findUniqueOrThrow({
        where: { id: runId },
      });
      await sleep(1000);
      const after = await prisma.simulationRun.findUniqueOrThrow({
        where: { id: runId },
      });

      expect(Number(after.currentTick - before.currentTick)).toBeGreaterThan(
        12,
      );
      expect(
        clients.every(({ socket }) => socket.readyState === WebSocket.OPEN),
      ).toBe(true);
    });
  });
});
