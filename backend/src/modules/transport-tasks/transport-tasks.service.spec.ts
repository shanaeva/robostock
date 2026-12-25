import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TransportTasksService } from './transport-tasks.service.js';

const OWNER_ID = 'owner';
const WAREHOUSE_ID = 'warehouse';
const createdAt = new Date('2026-12-11T10:00:00.000Z');
const task = {
  id: 'task',
  warehouseId: WAREHOUSE_ID,
  pickupPlatformId: 'from',
  dropoffPlatformId: 'to',
  pickupX: 1,
  pickupY: 0,
  dropoffX: 3,
  dropoffY: 0,
  status: 'QUEUED',
  assignedRobotId: null,
  errorReason: null,
  createdByUserId: OWNER_ID,
  createdAt,
  completedAt: null,
};
const response = {
  id: 'task',
  warehouseId: WAREHOUSE_ID,
  pickupPlatformId: 'from',
  dropoffPlatformId: 'to',
  pickup: { x: 1, y: 0 },
  dropoff: { x: 3, y: 0 },
  status: 'QUEUED',
  assignedRobotId: null,
  errorReason: null,
  createdByUserId: OWNER_ID,
  createdAt: createdAt.toISOString(),
  completedAt: null,
};
const from = { id: 'from', kind: 'receiving', x: 0, y: 0 };
const to = { id: 'to', kind: 'shipping', x: 4, y: 0 };

function createPrismaMock() {
  return {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    warehouse: { findFirst: vi.fn() },
    platform: { findFirst: vi.fn() },
    simulationRun: { findFirst: vi.fn() },
    simulationEvent: { create: vi.fn() },
    transportTask: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
    },
  };
}

describe('TransportTasksService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: TransportTasksService;

  beforeEach(() => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      (work: (tx: typeof prisma) => unknown) => work(prisma),
    );
    prisma.$queryRaw
      .mockResolvedValueOnce([{ width: 5, height: 1 }])
      .mockResolvedValue([from, to]);
    prisma.platform.findFirst
      .mockResolvedValueOnce(from)
      .mockResolvedValueOnce(to);
    prisma.transportTask.create.mockResolvedValue(task);
    service = new TransportTasksService(prisma as never);
  });

  describe('create', () => {
    const create = () =>
      service.create(OWNER_ID, WAREHOUSE_ID, {
        pickupPlatformId: 'from',
        dropoffPlatformId: 'to',
      });

    it('saves the platforms and the chosen cells', async () => {
      await expect(create()).resolves.toEqual(response);

      expect(prisma.transportTask.create).toHaveBeenCalledExactlyOnceWith({
        data: {
          warehouseId: WAREHOUSE_ID,
          pickupPlatformId: 'from',
          dropoffPlatformId: 'to',
          pickupX: 1,
          pickupY: 0,
          dropoffX: 3,
          dropoffY: 0,
          createdByUserId: OWNER_ID,
        },
      });
      expect(prisma.simulationEvent.create).not.toHaveBeenCalled();
    });

    it('looks for platforms only after locking the warehouse of the owner', async () => {
      await create();

      expect(prisma.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
        WAREHOUSE_ID,
        OWNER_ID,
      ]);
      const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
      const [read] = prisma.platform.findFirst.mock.invocationCallOrder;
      expect(lock).toBeLessThan(read ?? 0);
      expect(prisma.platform.findFirst.mock.calls[0]?.[0]).toMatchObject({
        where: { id: 'from', warehouseId: WAREHOUSE_ID },
      });
    });

    it('records an event in an active run', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue({
        id: 'run',
        currentTick: 7n,
      });

      await create();

      expect(prisma.simulationEvent.create).toHaveBeenCalledExactlyOnceWith({
        data: {
          simulationRunId: 'run',
          taskId: 'task',
          tick: 7n,
          eventType: 'TASK_CREATED',
        },
      });
    });

    it.each<[string, () => void, number]>([
      [
        'warehouse',
        () => prisma.$queryRaw.mockReset().mockResolvedValue([]),
        404,
      ],
      [
        'platform',
        () => prisma.platform.findFirst.mockReset().mockResolvedValue(null),
        404,
      ],
      [
        'receiving platform',
        () => prisma.platform.findFirst.mockReset().mockResolvedValue(to),
        422,
      ],
      [
        'shipping platform',
        () => prisma.platform.findFirst.mockReset().mockResolvedValue(from),
        422,
      ],
      [
        'way between them',
        () =>
          prisma.$queryRaw
            .mockReset()
            .mockResolvedValueOnce([{ width: 5, height: 1 }])
            .mockResolvedValue([from, to, { x: 2, y: 0 }]),
        422,
      ],
    ])(
      'rejects a request without a suitable %s',
      async (_name, arrange, status) => {
        arrange();

        await expect(create()).rejects.toMatchObject({ status });
        expect(prisma.transportTask.create).not.toHaveBeenCalled();
      },
    );
  });

  describe('list', () => {
    beforeEach(() => {
      prisma.warehouse.findFirst.mockResolvedValue({ id: WAREHOUSE_ID });
      prisma.transportTask.findMany.mockResolvedValue([task]);
    });

    it('continues after the cursor', async () => {
      prisma.transportTask.findFirst.mockResolvedValue({ id: 'c', createdAt });

      await expect(
        service.list(OWNER_ID, WAREHOUSE_ID, {
          limit: 1,
          status: 'QUEUED',
          cursor: 'c',
        }),
      ).resolves.toEqual({ items: [response], nextCursor: null });
      expect(prisma.transportTask.findMany).toHaveBeenCalledWith({
        where: {
          warehouseId: WAREHOUSE_ID,
          status: 'QUEUED',
          OR: [
            { createdAt: { gt: createdAt } },
            { createdAt, id: { gt: 'c' } },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 2,
      });
    });

    it('offers the last task as the next cursor when there are more', async () => {
      prisma.transportTask.findMany.mockResolvedValue([
        task,
        { ...task, id: 'next' },
      ]);

      await expect(
        service.list(OWNER_ID, WAREHOUSE_ID, { limit: 1 }),
      ).resolves.toEqual({ items: [response], nextCursor: 'task' });
    });

    it('rejects a foreign warehouse and an unknown cursor', async () => {
      prisma.transportTask.findFirst.mockResolvedValue(null);
      await expect(
        service.list(OWNER_ID, WAREHOUSE_ID, { limit: 1, cursor: 'c' }),
      ).rejects.toMatchObject({ status: 400 });

      prisma.warehouse.findFirst.mockResolvedValue(null);
      await expect(
        service.list(OWNER_ID, WAREHOUSE_ID, { limit: 1 }),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('get', () => {
    it('includes the active assignment', async () => {
      const assignment = {
        id: 'assignment',
        taskId: 'task',
        robotId: 'robot',
        simulationRunId: 'run',
        status: 'ACTIVE',
      };
      prisma.transportTask.findFirst.mockResolvedValue({
        ...task,
        completedAt: createdAt,
        assignments: [
          {
            ...assignment,
            assignedTick: 3n,
            assignedAt: createdAt,
            finishedAt: createdAt,
          },
        ],
      });

      await expect(service.get(OWNER_ID, 'task')).resolves.toEqual({
        ...response,
        completedAt: createdAt.toISOString(),
        assignment: {
          ...assignment,
          assignedTick: 3,
          assignedAt: createdAt.toISOString(),
          finishedAt: createdAt.toISOString(),
        },
      });
    });

    it('rejects an unknown or foreign task', async () => {
      prisma.transportTask.findFirst.mockResolvedValue(null);

      await expect(service.get(OWNER_ID, 'task')).rejects.toMatchObject({
        status: 404,
        message: 'Задание не найдено.',
      });
    });
  });

  describe('cancel', () => {
    const cancel = () => service.cancel(OWNER_ID, 'task');

    beforeEach(() => {
      prisma.transportTask.findFirst.mockResolvedValue({
        warehouseId: WAREHOUSE_ID,
      });
      prisma.transportTask.findUniqueOrThrow.mockResolvedValue(task);
      prisma.transportTask.update.mockResolvedValue({
        ...task,
        status: 'CANCELLED',
      });
    });

    it('cancels a queued task of the owner', async () => {
      await expect(cancel()).resolves.toEqual({
        ...response,
        status: 'CANCELLED',
      });

      expect(prisma.transportTask.findFirst.mock.calls[0]?.[0]).toMatchObject({
        where: { id: 'task', warehouse: { ownerId: OWNER_ID } },
      });
      expect(prisma.transportTask.update).toHaveBeenCalledExactlyOnceWith({
        where: { id: 'task' },
        data: { status: 'CANCELLED' },
      });
    });

    it.each([
      [null, 0],
      [{ id: 'run', currentTick: 7n }, 1],
    ])('tells an active run about it (%o)', async (run, count) => {
      prisma.simulationRun.findFirst.mockResolvedValue(run);

      await cancel();

      expect(prisma.simulationEvent.create.mock.calls).toEqual(
        Array(count).fill([
          {
            data: {
              simulationRunId: 'run',
              taskId: 'task',
              tick: 7n,
              eventType: 'TASK_CANCELLED',
            },
          },
        ]),
      );
    });

    it('checks the status only after locking the warehouse', async () => {
      await cancel();

      expect(prisma.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
        WAREHOUSE_ID,
        OWNER_ID,
      ]);
      const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
      const [read] =
        prisma.transportTask.findUniqueOrThrow.mock.invocationCallOrder;
      expect(lock).toBeLessThan(read ?? 0);
    });

    it.each(['IN_PROGRESS', 'COMPLETED', 'ERROR', 'CANCELLED'])(
      'rejects a task that is %s',
      async (status) => {
        prisma.transportTask.findUniqueOrThrow.mockResolvedValue({ status });

        await expect(cancel()).rejects.toMatchObject({
          status: 409,
          message: 'Отменить можно только задание, которое ещё в очереди.',
        });
        expect(prisma.transportTask.update).not.toHaveBeenCalled();
      },
    );

    it('rejects an unknown task and a warehouse that is gone', async () => {
      prisma.$queryRaw.mockReset().mockResolvedValue([]);
      await expect(cancel()).rejects.toMatchObject({ status: 404 });

      prisma.transportTask.findFirst.mockResolvedValue(null);
      await expect(cancel()).rejects.toMatchObject({
        status: 404,
        message: 'Задание не найдено.',
      });
      expect(prisma.transportTask.update).not.toHaveBeenCalled();
    });
  });
});
