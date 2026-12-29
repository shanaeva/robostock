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
  assignTask,
  commandRun,
  createUser,
  createWorld,
  driveRobot,
  findRobot,
  findState,
  login,
  queueOnWarehouse,
  requestCommand,
  requestStart,
  startRun,
  startTestApp,
  type Session,
  type TestApp,
  type World,
} from './simulation-fixture.js';

describe('Warehouse editing around simulations with PostgreSQL', () => {
  const ownerEmail = 'editing-owner@example.com';
  const inSimulation = {
    statusCode: 409,
    message:
      'Склад нельзя изменить, пока идёт симуляция. Сначала остановите её.',
  };
  let app: TestApp | undefined;
  let prisma: PrismaService;
  let ownerId: string;
  let owner: Session;
  let world: World;

  const requestEdit = (
    changes: readonly object[],
    warehouseId = world.warehouseId,
  ) => owner.send('patch', `/warehouses/${warehouseId}/objects`, { changes });
  const requestDeletion = () =>
    owner.send('delete', `/warehouses/${world.warehouseId}`);
  const moveRobot = (x: number, y: number) => ({
    type: 'move',
    objectType: 'robot',
    objectId: world.robotId,
    x,
    y,
  });
  const moveRobotInGroup = (x: number, y: number) => ({
    type: 'moveGroup',
    moves: [{ objectType: 'robot', objectId: world.robotId, x, y }],
  });
  const moveStation = (x: number, y: number) => ({
    type: 'move',
    objectType: 'station',
    objectId: world.stationId,
    x,
    y,
  });
  const remove = (objectType: string, objectId: string) => ({
    type: 'delete',
    objectType,
    objectId,
  });
  const createObstacle = (x: number, y: number) => ({
    type: 'create',
    objectType: 'obstacle',
    objectId: randomUUID(),
    x,
    y,
  });
  const createRobot = (x: number, y: number) => ({
    type: 'create',
    objectType: 'robot',
    objectId: randomUUID(),
    name: 'New robot',
    x,
    y,
  });
  const snapshot = () =>
    prisma.warehouse.findUniqueOrThrow({
      where: { id: world.warehouseId },
      include: {
        robots: { orderBy: { id: 'asc' } },
        obstacles: { orderBy: { id: 'asc' } },
        stations: { orderBy: { id: 'asc' } },
        platforms: { orderBy: { id: 'asc' } },
        transportTasks: { orderBy: { id: 'asc' } },
      },
    });
  const expectRejected = async (
    changes: readonly object[],
    status: number,
    message?: string,
  ) => {
    const before = await snapshot();

    const response = await requestEdit(changes).expect(status);

    if (message !== undefined) {
      expect(response.body).toEqual({ statusCode: status, message });
    }
    expect(await snapshot()).toEqual(before);
  };
  const stopAt = async (x: number, y: number) => {
    const { id } = await startRun(owner, world.warehouseId);
    await driveRobot(prisma, id, world.robotId, x, y);
    await commandRun(owner, id, 'stop');
  };

  beforeAll(async () => {
    app = await startTestApp();
    prisma = app.get(PrismaService);
    ownerId = (await createUser(prisma, ownerEmail)).id;
    owner = await login(app, ownerEmail);
  });

  beforeEach(async () => {
    world = await createWorld(prisma, ownerId);
  });

  afterEach(async () => {
    await prisma.warehouse.deleteMany({ where: { ownerId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: ownerEmail } });
    delete process.env.AUTH_RATE_LIMIT_ENABLED;
    await app?.close();
  });

  describe.each(['RUNNING', 'PAUSED'] as const)(
    'while a simulation is %s',
    (status) => {
      let runId: string;

      beforeEach(async () => {
        runId = (await startRun(owner, world.warehouseId)).id;

        if (status === 'PAUSED') {
          await commandRun(owner, runId, 'pause');
        }
      });

      it.each<[string, () => object]>([
        ['creating an object', () => createObstacle(1, 1)],
        ['moving a robot', () => moveRobot(4, 5)],
        ['moving a robot in a group', () => moveRobotInGroup(4, 5)],
        ['moving a station', () => moveStation(6, 6)],
        ['deleting an object', () => remove('obstacle', world.obstacleId)],
        ['deleting a robot', () => remove('robot', world.robotId)],
        [
          'rotating a station',
          () => ({
            type: 'rotate',
            objectType: 'station',
            objectId: world.stationId,
            direction: 'east',
          }),
        ],
        ['a change without effect', () => moveRobot(5, 6)],
        ['an invalid change', () => createObstacle(-1, -1)],
      ])('rejects %s', async (_name, makeChange) => {
        await expectRejected(
          [makeChange()],
          inSimulation.statusCode,
          inSimulation.message,
        );
      });

      it('rejects deleting the warehouse', async () => {
        const before = await snapshot();

        await requestDeletion().expect(409, inSimulation);

        expect(await snapshot()).toEqual(before);
        expect(
          await prisma.simulationRun.findUnique({ where: { id: runId } }),
        ).toMatchObject({ status });
      });

      it('allows renaming the warehouse', async () => {
        await owner
          .send('patch', `/warehouses/${world.warehouseId}`, {
            name: 'Renamed warehouse',
          })
          .expect(204);
      });

      it('allows editing another warehouse', async () => {
        const second = await createWorld(prisma, ownerId, 'Second warehouse');

        await requestEdit([createObstacle(1, 1)], second.warehouseId).expect(
          204,
        );
      });

      it('allows editing right after the stop', async () => {
        await commandRun(owner, runId, 'stop');

        await requestEdit([createObstacle(1, 1), moveRobot(4, 5)]).expect(204);
        expect(await findRobot(prisma, world.robotId)).toMatchObject({
          x: 4,
          y: 5,
        });
      });

      it('allows deleting the warehouse right after the stop', async () => {
        await assignTask(prisma, world, { loaded: true });
        await commandRun(owner, runId, 'stop');

        await requestDeletion().expect(204);

        const where = { warehouseId: world.warehouseId };
        expect(await prisma.robot.count({ where })).toBe(0);
        expect(await prisma.transportTask.count({ where })).toBe(0);
        expect(await prisma.simulationRun.count({ where })).toBe(0);
      });
    },
  );

  describe('races', () => {
    it('rejects an edit queued behind a start', async () => {
      const [start, edit] = await queueOnWarehouse(prisma, world.warehouseId, [
        () => requestStart(owner, world.warehouseId),
        () => requestEdit([moveRobot(4, 5)]),
      ]);

      expect([start?.status, edit?.status]).toEqual([201, 409]);
      expect(await findRobot(prisma, world.robotId)).toMatchObject({
        x: 5,
        y: 6,
      });
    });

    it('starts from the position of an edit queued before the start', async () => {
      const [edit, start] = await queueOnWarehouse(prisma, world.warehouseId, [
        () => requestEdit([moveRobot(4, 5)]),
        () => requestStart(owner, world.warehouseId),
      ]);

      expect([edit?.status, start?.status]).toEqual([204, 201]);
      const { id } = start?.body as { id: string };
      expect(await findState(prisma, id, world.robotId)).toMatchObject({
        x: 4,
        y: 5,
      });
    });

    it.each([
      ['accepts an edit queued behind a stop', true, [200, 204]],
      ['rejects an edit queued before a stop', false, [409, 200]],
    ] as const)('%s', async (_name, stopFirst, expected) => {
      const { id } = await startRun(owner, world.warehouseId);
      const stop = () => requestCommand(owner, id, 'stop');
      const edit = () => requestEdit([moveRobot(4, 5)]);

      const responses = await queueOnWarehouse(
        prisma,
        world.warehouseId,
        stopFirst ? [stop, edit] : [edit, stop],
      );

      expect(responses.map(({ status }) => status)).toEqual(expected);
      expect(await findRobot(prisma, world.robotId)).toMatchObject(
        stopFirst ? { x: 4, y: 5 } : { x: 5, y: 6 },
      );
    });

    it('rejects a warehouse deletion queued behind a start', async () => {
      const [start, deletion] = await queueOnWarehouse(
        prisma,
        world.warehouseId,
        [() => requestStart(owner, world.warehouseId), requestDeletion],
      );

      expect([start?.status, deletion?.status]).toEqual([201, 409]);
      expect(
        await prisma.simulationRun.count({
          where: { warehouseId: world.warehouseId, status: 'RUNNING' },
        }),
      ).toBe(1);
    });

    it('never lets unordered edits slip into a running simulation', async () => {
      const [start, ...edits] = await Promise.all([
        requestStart(owner, world.warehouseId),
        requestEdit([moveRobot(4, 5)]),
        requestEdit([moveRobot(6, 5)]),
      ]);

      expect(start.status).toBe(201);
      for (const { status } of edits) {
        expect([204, 409]).toContain(status);
      }
      const { id } = start.body as { id: string };
      const { x, y } = await findState(prisma, id, world.robotId);
      expect(await findRobot(prisma, world.robotId)).toMatchObject({ x, y });
    });
  });

  describe('saved robots away from stations', () => {
    it('stay where the simulation stopped while other objects change', async () => {
      await stopAt(12, 13);

      await requestEdit([
        createObstacle(1, 1),
        remove('obstacle', world.obstacleId),
      ]).expect(204);

      expect(await findRobot(prisma, world.robotId)).toMatchObject({
        x: 12,
        y: 13,
      });
    });

    it.each([
      ['a move', moveRobot],
      ['a group move', moveRobotInGroup],
    ] as const)(
      'go to any free cell with cargo and task by %s',
      async (_name, move) => {
        const task = await assignTask(prisma, world, { loaded: true });
        await stopAt(12, 13);

        await requestEdit([move(0, 19)]).expect(204);

        expect(await findRobot(prisma, world.robotId)).toEqual({
          x: 0,
          y: 19,
          carriedTaskId: task.id,
        });
        expect(
          await prisma.transportTask.findUnique({ where: { id: task.id } }),
        ).toEqual(task);
        const next = await startRun(owner, world.warehouseId);
        expect(await findState(prisma, next.id, world.robotId)).toEqual({
          x: 0,
          y: 19,
          phase: 'TO_DROPOFF',
          targetX: 15,
          targetY: 16,
        });
      },
    );

    it('keep a task that was not picked up yet', async () => {
      const task = await assignTask(prisma, world, { loaded: false });
      await stopAt(12, 13);

      await requestEdit([moveRobot(0, 19)]).expect(204);

      expect(
        await prisma.transportTask.findUnique({ where: { id: task.id } }),
      ).toEqual(task);
      const next = await startRun(owner, world.warehouseId);
      expect(await findState(prisma, next.id, world.robotId)).toMatchObject({
        phase: 'TO_PICKUP',
        targetX: 2,
        targetY: 3,
      });
    });

    it('can leave their station even before the first simulation', async () => {
      await requestEdit([moveRobot(0, 19)]).expect(204);
      await requestEdit([moveRobot(19, 0)]).expect(204);

      expect(await findRobot(prisma, world.robotId)).toMatchObject({
        x: 19,
        y: 0,
      });
    });

    it.each([
      ['an obstacle', 10, 10],
      ['a station', 5, 5],
      ['another robot', 5, 4],
      ['a cell left of the map', -1, 0],
      ['a cell above the map', 0, -1],
      ['a cell right of the map', 20, 0],
      ['a cell below the map', 0, 20],
    ])('cannot move onto %s', async (_name, x, y) => {
      await assignTask(prisma, world, { loaded: true });
      await stopAt(12, 13);

      await expectRejected([moveRobot(x, y)], 422);
      await expectRejected([moveRobotInGroup(x, y)], 422);
    });

    it('cannot move onto a platform', async () => {
      await prisma.platform.create({
        data: {
          warehouseId: world.warehouseId,
          kind: 'receiving',
          x: 7,
          y: 7,
        },
      });

      await expectRejected([moveRobot(7, 7)], 422);
    });

    it('block their cell for other objects', async () => {
      await stopAt(12, 13);

      await expectRejected([createObstacle(12, 13)], 422);
    });
  });

  describe('new robots', () => {
    const notAdjacent = (x: number, y: number) =>
      `Change 0: Robot at (${String(x)}, ${String(y)}) must be adjacent to a station`;

    it('need a station next to their cell', async () => {
      await expectRejected([createRobot(1, 1)], 422, notAdjacent(1, 1));
      await expectRejected([createRobot(6, 6)], 422, notAdjacent(6, 6));

      await requestEdit([createRobot(4, 5)]).expect(204);
    });

    it('need a station next to their cell after a simulation as well', async () => {
      await stopAt(12, 13);

      await expectRejected([createRobot(1, 1)], 422, notAdjacent(1, 1));
      await requestEdit([createRobot(4, 5)]).expect(204);
    });

    it('cannot leave the station in the batch that creates them', async () => {
      const robot = createRobot(4, 5);

      await expectRejected(
        [robot, { ...moveRobot(1, 1), objectId: robot.objectId }],
        422,
        notAdjacent(1, 1),
      );
    });
  });

  describe('station protection', () => {
    it('still keeps a station from leaving its robots', async () => {
      await expectRejected([moveStation(15, 15)], 422);
    });

    it('still keeps a station next to a robot from being deleted', async () => {
      await expectRejected([remove('station', world.stationId)], 422);
    });

    it('releases a station once its robots moved away', async () => {
      await requestEdit([
        moveRobot(12, 13),
        {
          type: 'move',
          objectType: 'robot',
          objectId: world.secondRobotId,
          x: 13,
          y: 13,
        },
        remove('station', world.stationId),
      ]).expect(204);
    });
  });

  describe('deleting robots', () => {
    const unfinishedTask =
      'Change 0: Robot cannot be deleted while it has an unfinished task';

    it.each([
      ['an unfinished task', false],
      ['cargo', true],
    ])('is rejected with %s', async (_name, loaded) => {
      await assignTask(prisma, world, { loaded });

      await expectRejected(
        [remove('robot', world.robotId)],
        422,
        unfinishedTask,
      );

      await stopAt(12, 13);
      await expectRejected(
        [remove('robot', world.robotId)],
        422,
        unfinishedTask,
      );
    });

    it('rolls back the rest of the batch', async () => {
      await assignTask(prisma, world, { loaded: true });

      await expectRejected(
        [createObstacle(1, 1), remove('robot', world.robotId)],
        422,
      );
    });

    it('is allowed for an idle robot and once the task is finished', async () => {
      const task = await assignTask(prisma, world, { loaded: true });
      await requestEdit([remove('robot', world.secondRobotId)]).expect(204);

      await prisma.$transaction([
        prisma.robot.update({
          where: { id: world.robotId },
          data: { carriedTaskId: null },
        }),
        prisma.transportTask.update({
          where: { id: task.id },
          data: {
            status: 'COMPLETED',
            assignedRobotId: null,
            completedAt: new Date(),
          },
        }),
      ]);
      await requestEdit([remove('robot', world.robotId)]).expect(204);

      expect(
        await prisma.robot.count({
          where: { warehouseId: world.warehouseId },
        }),
      ).toBe(0);
    });

    it('leaves nothing to start', async () => {
      await requestEdit([
        remove('robot', world.robotId),
        remove('robot', world.secondRobotId),
      ]).expect(204);

      await requestStart(owner, world.warehouseId).expect(422);
    });
  });
});
