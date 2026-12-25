import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { SimulationTickService } from './simulation-tick.service.js';

const run = { runId: 'run', warehouseId: 'warehouse', ownerId: 'owner' };

function createPrismaMock() {
  return {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    simulationRun: { findFirst: vi.fn(), update: vi.fn() },
  };
}

describe('SimulationTickService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: SimulationTickService;
  const feed = { publish: vi.fn() };

  beforeEach(() => {
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      (work: (tx: typeof prisma) => unknown) => work(prisma),
    );
    prisma.$queryRaw
      .mockResolvedValueOnce([{ width: 5, height: 5 }])
      .mockResolvedValue([]);
    prisma.simulationRun.findFirst.mockResolvedValue({ currentTick: 7n });
    service = new SimulationTickService(prisma as never, feed as never);
  });

  it('advances the run by one tick', async () => {
    await expect(service.tick(run)).resolves.toBe(true);

    expect(prisma.simulationRun.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'run' },
      data: { currentTick: 8 },
    });
  });

  it('reads the run only after locking the warehouse of its owner', async () => {
    await service.tick(run);

    expect(prisma.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
      'warehouse',
      'owner',
    ]);
    const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
    const [read] = prisma.simulationRun.findFirst.mock.invocationCallOrder;
    expect(lock).toBeLessThan(read ?? 0);
    expect(prisma.simulationRun.findFirst.mock.calls[0]?.[0]).toMatchObject({
      where: { id: 'run', status: 'RUNNING' },
    });
  });

  it('does nothing for a run that is not running', async () => {
    prisma.simulationRun.findFirst.mockResolvedValue(null);

    await expect(service.tick(run)).resolves.toBe(false);
    expect(prisma.simulationRun.update).not.toHaveBeenCalled();
  });

  it('does nothing without the warehouse', async () => {
    prisma.$queryRaw.mockReset().mockResolvedValue([]);

    await expect(service.tick(run)).resolves.toBe(false);
    expect(prisma.simulationRun.update).not.toHaveBeenCalled();
  });

  it.each([
    ['nothing more for a busy robot', { phase: 'TO_PICKUP' }, 0],
    ['the queue for a free robot', { phase: 'IDLE' }, 1],
    [
      'the reserved cells for a waiting robot',
      { phase: 'TO_PICKUP', mode: 'WAITING', waitReason: 'CELL_OCCUPIED' },
      1,
    ],
    [
      'the reserved cells for a robot that steps aside',
      { phase: 'TO_PICKUP', refuge: { x: 0, y: 0 } },
      1,
    ],
  ])('loads %s', async (_name, state, extraQueries) => {
    prisma.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([{ width: 5, height: 5 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'robot',
          name: 'R-1',
          position: { x: 0, y: 0 },
          target: null,
          nextStep: null,
          refuge: null,
          task: null,
          assignedTick: null,
          mode: 'ACTIVE',
          waitReason: null,
          waitingSinceTick: 1,
          ...state,
        },
      ])
      .mockResolvedValue([]);

    await service.tick(run);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3 + extraQueries);
  });

  it('reports a busy warehouse as 503', async () => {
    prisma.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('busy', {
        code: 'P2028',
        clientVersion: 'unit-test',
      }),
    );

    await expect(service.tick(run)).rejects.toMatchObject({ status: 503 });
  });
});
