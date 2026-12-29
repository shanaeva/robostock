import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationRecoveryService } from './simulation-recovery.service.js';

const interrupted = (id: string) => ({
  id,
  warehouseId: `warehouse-${id}`,
  warehouse: { ownerId: 'owner' },
});

function createPrismaMock() {
  return {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    simulationRun: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    taskAssignment: { updateMany: vi.fn() },
    route: { updateMany: vi.fn() },
    alert: { updateMany: vi.fn() },
  };
}

describe('SimulationRecoveryService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: SimulationRecoveryService;
  const logError = vi.spyOn(Logger.prototype, 'error');
  const logWarning = vi.spyOn(Logger.prototype, 'warn');

  beforeEach(() => {
    logError.mockReset();
    logWarning.mockReset();
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      (work: (tx: typeof prisma) => unknown) => work(prisma),
    );
    prisma.$queryRaw.mockResolvedValue([{ width: 10, height: 10 }]);
    prisma.simulationRun.findFirst.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve({ id: where.id, currentTick: 3n }),
    );
    service = new SimulationRecoveryService(prisma as never);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('does nothing when no run was interrupted', async () => {
    prisma.simulationRun.findMany.mockResolvedValue([]);

    await service.onApplicationBootstrap();

    expect(prisma.simulationRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { in: ['RUNNING', 'PAUSED'] } },
      }),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(logWarning).not.toHaveBeenCalled();
  });

  it('stops every interrupted run in its own transaction', async () => {
    prisma.simulationRun.findMany.mockResolvedValue([
      interrupted('a'),
      interrupted('b'),
    ]);

    await service.onApplicationBootstrap();

    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    for (const id of ['a', 'b']) {
      expect(prisma.simulationRun.update).toHaveBeenCalledWith({
        where: { id },
        data: {
          status: 'STOPPED',
          endedAt: expect.any(Date) as Date,
          events: {
            create: {
              tick: 3n,
              eventType: 'SIMULATION_STOPPED',
              payload: { reason: 'SERVER_RESTART' },
            },
          },
        },
      });
    }
    expect(logWarning).toHaveBeenCalledTimes(2);
    expect(logError).not.toHaveBeenCalled();
  });

  it('locks the warehouse before reading the run again', async () => {
    prisma.simulationRun.findMany.mockResolvedValue([interrupted('a')]);

    await service.onApplicationBootstrap();

    expect(prisma.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
      'warehouse-a',
      'owner',
    ]);
    const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
    const [read] = prisma.simulationRun.findFirst.mock.invocationCallOrder;
    expect(lock).toBeLessThan(read ?? 0);
  });

  it('skips a run that is no longer active', async () => {
    prisma.simulationRun.findMany.mockResolvedValue([interrupted('a')]);
    prisma.simulationRun.findFirst.mockResolvedValue(null);

    await service.onApplicationBootstrap();

    expect(prisma.simulationRun.update).not.toHaveBeenCalled();
  });

  it.each([
    ['an error', new TypeError('secret detail'), 'TypeError'],
    ['a thrown value', 'secret detail', 'string'],
  ])(
    'reports %s without details and recovers the remaining runs',
    async (_name, failure, reason) => {
      prisma.simulationRun.findMany.mockResolvedValue([
        interrupted('a'),
        interrupted('b'),
      ]);
      prisma.$transaction.mockRejectedValueOnce(failure);

      await service.onApplicationBootstrap();

      expect(logError).toHaveBeenCalledExactlyOnceWith(
        `Simulation run a was not recovered (${reason}). Its warehouse stays locked.`,
      );
      expect(logWarning).toHaveBeenCalledExactlyOnceWith(
        'Simulation run b was stopped after a restart.',
      );
    },
  );

  it('does not let the application start when runs cannot be read', async () => {
    const failure = new Error('database is down');
    prisma.simulationRun.findMany.mockRejectedValue(failure);

    await expect(service.onApplicationBootstrap()).rejects.toBe(failure);
  });
});
