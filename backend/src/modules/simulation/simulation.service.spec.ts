import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { SimulationService } from './simulation.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const WAREHOUSE_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_RUN_ID = '44444444-4444-4444-8444-444444444444';
const startedAt = new Date('2026-12-10T10:00:00.000Z');
const endedAt = new Date('2026-12-10T11:00:00.000Z');

const run = {
  id: RUN_ID,
  warehouseId: WAREHOUSE_ID,
  status: 'RUNNING',
  tickDurationMs: 500,
  currentTick: 7n,
  startedAt,
  endedAt: null,
};
const response = {
  id: RUN_ID,
  warehouseId: WAREHOUSE_ID,
  status: 'RUNNING',
  tickDurationMs: 500,
  currentTick: 7,
  startedAt: startedAt.toISOString(),
  endedAt: null,
};
const task = { id: 'task', pickupX: 2, pickupY: 3, dropoffX: 7, dropoffY: 8 };
const robots = [
  {
    id: 'idle',
    name: 'R-1',
    x: 1,
    y: 1,
    carriedTaskId: null,
    assignedTask: null,
  },
  {
    id: 'loaded',
    name: 'R-2',
    x: 2,
    y: 1,
    carriedTaskId: task.id,
    assignedTask: task,
  },
];
const warehouse = {
  width: 10,
  height: 10,
  robots,
  obstacles: [],
  stations: [],
  platforms: [],
};

function createPrismaMock() {
  return {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    warehouse: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn() },
    simulationRun: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    taskAssignment: { updateMany: vi.fn() },
    route: { updateMany: vi.fn() },
    alert: { updateMany: vi.fn() },
  };
}

describe('SimulationService', () => {
  const ticking = {
    runId: RUN_ID,
    warehouseId: WAREHOUSE_ID,
    ownerId: OWNER_ID,
    tickDurationMs: 500,
  };
  const runner = { start: vi.fn() };
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: SimulationService;

  beforeEach(() => {
    runner.start.mockReset();
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      (work: (tx: typeof prisma) => unknown) => work(prisma),
    );
    prisma.$queryRaw.mockResolvedValue([{ width: 10, height: 10 }]);
    service = new SimulationService(prisma as never, runner as never);
  });

  describe('start', () => {
    const start = () =>
      service.start(OWNER_ID, WAREHOUSE_ID, { tickDurationMs: 250 });

    beforeEach(() => {
      prisma.simulationRun.findFirst.mockResolvedValue(null);
      prisma.warehouse.findUniqueOrThrow.mockResolvedValue(warehouse);
      prisma.simulationRun.create.mockResolvedValue(run);
    });

    it('creates a run with robot states, assignments and an event', async () => {
      await expect(start()).resolves.toEqual(response);

      expect(prisma.simulationRun.create).toHaveBeenCalledExactlyOnceWith({
        data: {
          warehouseId: WAREHOUSE_ID,
          tickDurationMs: 250,
          robotStates: {
            createMany: {
              data: [
                { robotId: 'idle', x: 1, y: 1, phase: 'IDLE' },
                {
                  robotId: 'loaded',
                  x: 2,
                  y: 1,
                  phase: 'TO_DROPOFF',
                  targetX: 7,
                  targetY: 8,
                },
              ],
            },
          },
          taskAssignments: {
            createMany: {
              data: [{ robotId: 'loaded', taskId: 'task', assignedTick: 0 }],
            },
          },
          events: { create: { tick: 0, eventType: 'SIMULATION_STARTED' } },
        },
      });
    });

    it('locks the warehouse before looking for an active run', async () => {
      await start();

      expect(prisma.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
        WAREHOUSE_ID,
        OWNER_ID,
      ]);
      const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
      const [check] = prisma.simulationRun.findFirst.mock.invocationCallOrder;
      expect(lock).toBeLessThan(check ?? 0);
    });

    it('rejects a missing or foreign warehouse', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await expect(start()).rejects.toMatchObject({
        status: 404,
        message: 'Склад не найден.',
      });
      expect(prisma.simulationRun.create).not.toHaveBeenCalled();
    });

    it('rejects a second active run', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue({ id: RUN_ID });

      await expect(start()).rejects.toMatchObject({ status: 409 });
      expect(prisma.simulationRun.create).not.toHaveBeenCalled();
    });

    it('rejects a warehouse that cannot be simulated', async () => {
      prisma.warehouse.findUniqueOrThrow.mockResolvedValue({
        ...warehouse,
        robots: [],
      });

      await expect(start()).rejects.toMatchObject({
        status: 422,
        message: 'На складе нет роботов.',
      });
      expect(prisma.simulationRun.create).not.toHaveBeenCalled();
    });

    it('reports a busy warehouse as 503', async () => {
      prisma.$transaction.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('busy', {
          code: 'P2028',
          clientVersion: 'unit-test',
        }),
      );

      await expect(start()).rejects.toMatchObject({ status: 503 });
    });

    it('propagates a failing write', async () => {
      const failure = new Error('write failed');
      prisma.simulationRun.create.mockRejectedValue(failure);

      await expect(start()).rejects.toBe(failure);
    });

    it('starts ticking once the transaction is committed', async () => {
      prisma.$transaction.mockImplementation(
        async (work: (tx: typeof prisma) => Promise<unknown>) => {
          const result = await work(prisma);
          expect(runner.start).not.toHaveBeenCalled();

          return result;
        },
      );

      await start();

      expect(runner.start).toHaveBeenCalledExactlyOnceWith(ticking);
    });

    it('does not start ticking when the commit fails', async () => {
      prisma.$transaction.mockImplementation(
        async (work: (tx: typeof prisma) => Promise<unknown>) => {
          await work(prisma);
          throw new Error('commit failed');
        },
      );

      await expect(start()).rejects.toThrow('commit failed');
      expect(runner.start).not.toHaveBeenCalled();
    });
  });

  describe('lifecycle commands', () => {
    beforeEach(() => {
      prisma.simulationRun.findFirst.mockResolvedValue({
        warehouseId: WAREHOUSE_ID,
      });
      prisma.simulationRun.update.mockImplementation(
        ({ data }: { data: { status: string } }) =>
          Promise.resolve({ ...run, status: data.status }),
      );
    });

    it.each([
      ['pause', 'RUNNING', 'PAUSED', 'SIMULATION_PAUSED'],
      ['resume', 'PAUSED', 'RUNNING', 'SIMULATION_RESUMED'],
    ] as const)(
      '%s turns %s into %s at the current tick',
      async (command, status, next, eventType) => {
        prisma.simulationRun.findUniqueOrThrow.mockResolvedValue({
          ...run,
          status,
        });

        await expect(service[command](OWNER_ID, RUN_ID)).resolves.toEqual({
          ...response,
          status: next,
        });
        expect(prisma.simulationRun.update).toHaveBeenCalledExactlyOnceWith({
          where: { id: RUN_ID },
          data: { status: next, events: { create: { tick: 7n, eventType } } },
        });
      },
    );

    it('resume starts ticking again', async () => {
      prisma.simulationRun.findUniqueOrThrow.mockResolvedValue({
        ...run,
        status: 'PAUSED',
      });

      await service.resume(OWNER_ID, RUN_ID);

      expect(runner.start).toHaveBeenCalledExactlyOnceWith(ticking);
    });

    it.each(['pause', 'stop'] as const)(
      '%s does not start ticking',
      async (command) => {
        prisma.simulationRun.findUniqueOrThrow.mockResolvedValue(run);

        await service[command](OWNER_ID, RUN_ID);

        expect(runner.start).not.toHaveBeenCalled();
      },
    );

    it.each(['RUNNING', 'PAUSED'])('stop ends a %s run', async (status) => {
      prisma.simulationRun.findUniqueOrThrow.mockResolvedValue({
        ...run,
        status,
      });

      await expect(service.stop(OWNER_ID, RUN_ID)).resolves.toEqual({
        ...response,
        status: 'STOPPED',
      });
      const active = { simulationRunId: RUN_ID, status: 'ACTIVE' };
      const anyDate = expect.any(Date) as Date;
      expect(prisma.taskAssignment.updateMany).toHaveBeenCalledWith({
        where: active,
        data: { status: 'CANCELLED', finishedAt: anyDate },
      });
      expect(prisma.route.updateMany).toHaveBeenCalledWith({
        where: active,
        data: { status: 'REPLACED' },
      });
      expect(prisma.simulationRun.update).toHaveBeenCalledExactlyOnceWith({
        where: { id: RUN_ID },
        data: {
          status: 'STOPPED',
          endedAt: anyDate,
          events: { create: { tick: 7n, eventType: 'SIMULATION_STOPPED' } },
        },
      });
    });

    it.each([
      ['pause', 'PAUSED'],
      ['pause', 'STOPPED'],
      ['resume', 'RUNNING'],
      ['resume', 'STOPPED'],
      ['stop', 'STOPPED'],
    ] as const)('%s is rejected for a %s run', async (command, status) => {
      prisma.simulationRun.findUniqueOrThrow.mockResolvedValue({
        ...run,
        status,
      });

      await expect(service[command](OWNER_ID, RUN_ID)).rejects.toMatchObject({
        status: 409,
      });
      expect(prisma.simulationRun.update).not.toHaveBeenCalled();
      expect(prisma.taskAssignment.updateMany).not.toHaveBeenCalled();
      expect(runner.start).not.toHaveBeenCalled();
    });

    it.each(['pause', 'resume', 'stop'] as const)(
      '%s rejects a missing or foreign run without locking',
      async (command) => {
        prisma.simulationRun.findFirst.mockResolvedValue(null);

        await expect(service[command](OWNER_ID, RUN_ID)).rejects.toMatchObject({
          status: 404,
          message: 'Симуляция не найдена.',
        });
        expect(prisma.simulationRun.findFirst).toHaveBeenCalledWith({
          where: { id: RUN_ID, warehouse: { ownerId: OWNER_ID } },
          select: { warehouseId: true },
        });
        expect(prisma.$queryRaw).not.toHaveBeenCalled();
      },
    );

    it('rejects a run whose warehouse disappears before the lock', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await expect(service.stop(OWNER_ID, RUN_ID)).rejects.toMatchObject({
        status: 404,
      });
      expect(prisma.simulationRun.update).not.toHaveBeenCalled();
    });

    it('reads the status only after taking the lock', async () => {
      prisma.simulationRun.findUniqueOrThrow.mockResolvedValue(run);
      await service.pause(OWNER_ID, RUN_ID);

      const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
      const [read] =
        prisma.simulationRun.findUniqueOrThrow.mock.invocationCallOrder;
      expect(lock).toBeLessThan(read ?? 0);
    });
  });

  describe('reading', () => {
    it('returns a stopped run with its end', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue({
        ...run,
        status: 'STOPPED',
        endedAt,
      });

      await expect(service.get(OWNER_ID, RUN_ID)).resolves.toEqual({
        ...response,
        status: 'STOPPED',
        endedAt: endedAt.toISOString(),
      });
      expect(prisma.simulationRun.findFirst).toHaveBeenCalledWith({
        where: { id: RUN_ID, warehouse: { ownerId: OWNER_ID } },
      });
    });

    it('reports a missing or foreign run', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue(null);

      await expect(service.get(OWNER_ID, RUN_ID)).rejects.toMatchObject({
        status: 404,
      });
    });

    it('returns the active run', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue(run);

      await expect(service.getActive(OWNER_ID, WAREHOUSE_ID)).resolves.toEqual(
        response,
      );
      expect(prisma.simulationRun.findFirst).toHaveBeenCalledWith({
        where: {
          warehouseId: WAREHOUSE_ID,
          warehouse: { ownerId: OWNER_ID },
          status: { in: ['RUNNING', 'PAUSED'] },
        },
      });
    });

    it('reports a missing active run', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue(null);

      await expect(
        service.getActive(OWNER_ID, WAREHOUSE_ID),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('history', () => {
    const list = (query: { limit: number; cursor?: string }) =>
      service.list(OWNER_ID, WAREHOUSE_ID, query);

    beforeEach(() => {
      prisma.warehouse.findFirst.mockResolvedValue({ id: WAREHOUSE_ID });
    });

    it('returns the last page without a cursor', async () => {
      prisma.simulationRun.findMany.mockResolvedValue([run]);

      await expect(list({ limit: 1 })).resolves.toEqual({
        items: [response],
        nextCursor: null,
      });
      expect(prisma.simulationRun.findMany).toHaveBeenCalledWith({
        where: { warehouseId: WAREHOUSE_ID },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 2,
      });
    });

    it('returns a cursor when more runs follow', async () => {
      prisma.simulationRun.findMany.mockResolvedValue([
        run,
        { ...run, id: OTHER_RUN_ID },
      ]);

      await expect(list({ limit: 1 })).resolves.toEqual({
        items: [response],
        nextCursor: RUN_ID,
      });
    });

    it('continues after the cursor', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue({ id: RUN_ID });
      prisma.simulationRun.findMany.mockResolvedValue([]);

      await expect(list({ limit: 5, cursor: RUN_ID })).resolves.toEqual({
        items: [],
        nextCursor: null,
      });
      expect(prisma.simulationRun.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: { id: RUN_ID }, skip: 1, take: 6 }),
      );
    });

    it('rejects a cursor of another warehouse', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue(null);

      await expect(list({ limit: 5, cursor: RUN_ID })).rejects.toMatchObject({
        status: 400,
      });
      expect(prisma.simulationRun.findFirst).toHaveBeenCalledWith({
        where: { id: RUN_ID, warehouseId: WAREHOUSE_ID },
        select: { id: true },
      });
      expect(prisma.simulationRun.findMany).not.toHaveBeenCalled();
    });

    it('rejects a missing or foreign warehouse', async () => {
      prisma.warehouse.findFirst.mockResolvedValue(null);

      await expect(list({ limit: 5 })).rejects.toMatchObject({ status: 404 });
      expect(prisma.warehouse.findFirst).toHaveBeenCalledWith({
        where: { id: WAREHOUSE_ID, ownerId: OWNER_ID },
        select: { id: true },
      });
      expect(prisma.simulationRun.findMany).not.toHaveBeenCalled();
    });
  });
});
