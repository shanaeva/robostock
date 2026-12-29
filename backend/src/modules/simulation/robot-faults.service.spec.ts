import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RobotFaultsService } from './robot-faults.service.js';

const OWNER_ID = 'owner';
const WAREHOUSE_ID = 'warehouse';
const target = { runId: 'run', robotId: 'robot' };
const where = {
  simulationRunId_robotId: { simulationRunId: 'run', robotId: 'robot' },
};

function createState(mode: string, status = 'RUNNING', taskId?: string) {
  return {
    robotId: 'robot',
    x: 3,
    y: 4,
    targetX: 5,
    targetY: 6,
    phase: 'TO_PICKUP',
    mode,
    waitReason: null,
    waitingSinceTick: null,
    updatedTick: 7n,
    simulationRun: { status, currentTick: 7n },
    robot: {
      name: 'R-1',
      carriedTaskId: null,
      assignedTask: taskId === undefined ? null : { id: taskId },
    },
  };
}

function createPrismaMock() {
  return {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    robotRuntimeState: {
      findFirst: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
    },
    route: { updateMany: vi.fn() },
    alert: { create: vi.fn(), updateMany: vi.fn() },
    simulationEvent: { create: vi.fn() },
  };
}

describe('RobotFaultsService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: RobotFaultsService;
  const feed = { publish: vi.fn() };

  const breakDown = () => service.breakDown(OWNER_ID, target);
  const recover = () => service.recover(OWNER_ID, target);
  const expectNothingSaved = () => {
    for (const save of [
      prisma.robotRuntimeState.update,
      prisma.route.updateMany,
      prisma.alert.create,
      prisma.alert.updateMany,
      prisma.simulationEvent.create,
    ]) {
      expect(save).not.toHaveBeenCalled();
    }
    expect(feed.publish).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    feed.publish.mockReset();
    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      (work: (tx: typeof prisma) => unknown) => work(prisma),
    );
    prisma.$queryRaw.mockResolvedValue([{ width: 5, height: 5 }]);
    prisma.robotRuntimeState.findFirst.mockResolvedValue({
      simulationRun: { warehouseId: WAREHOUSE_ID },
    });
    service = new RobotFaultsService(prisma as never, feed as never);
  });

  it.each([undefined, 'task'])(
    'stops a robot and reports it (task %s)',
    async (taskId) => {
      prisma.robotRuntimeState.findUniqueOrThrow.mockResolvedValue(
        createState('WAITING', 'RUNNING', taskId),
      );

      await breakDown();

      const subject = {
        simulationRunId: 'run',
        robotId: 'robot',
        taskId: taskId ?? null,
      };
      expect(prisma.robotRuntimeState.update).toHaveBeenCalledExactlyOnceWith({
        where,
        data: {
          mode: 'FAULTY',
          waitReason: null,
          waitingSinceTick: null,
          updatedTick: 7n,
        },
      });
      expect(prisma.alert.create).toHaveBeenCalledExactlyOnceWith({
        data: {
          ...subject,
          category: 'ROBOT_BREAKDOWN',
          severity: 'CRITICAL',
          message: 'Робот «R-1» неисправен.',
          createdTick: 7n,
        },
      });
      expect(prisma.simulationEvent.create).toHaveBeenCalledExactlyOnceWith({
        data: { ...subject, tick: 7n, eventType: 'ROBOT_BREAKDOWN' },
      });
      expect(prisma.route.updateMany).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, 'task'])(
    'puts a robot back to work (task %s)',
    async (taskId) => {
      prisma.robotRuntimeState.findUniqueOrThrow.mockResolvedValue(
        createState('FAULTY', 'PAUSED', taskId),
      );

      await recover();

      const owned = { simulationRunId: 'run', robotId: 'robot' };
      expect(prisma.robotRuntimeState.update).toHaveBeenCalledExactlyOnceWith({
        where,
        data: { mode: 'ACTIVE', updatedTick: 7n },
      });
      expect(prisma.route.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { ...owned, status: 'ACTIVE' },
        data: { status: 'REPLACED' },
      });
      expect(prisma.alert.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { ...owned, status: 'OPEN' },
        data: { status: 'RESOLVED', resolvedAt: expect.any(Date) as Date },
      });
      expect(prisma.simulationEvent.create).toHaveBeenCalledExactlyOnceWith({
        data: {
          ...owned,
          taskId: taskId ?? null,
          tick: 7n,
          eventType: 'ROBOT_RECOVERED',
        },
      });
      expect(prisma.alert.create).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['a broken robot', breakDown, 'FAULTY', 'RUNNING', 'Робот уже неисправен.'],
    ['a working robot', recover, 'ACTIVE', 'RUNNING', 'Робот исправен.'],
    ['a waiting robot', recover, 'WAITING', 'PAUSED', 'Робот исправен.'],
    ['a stopped run', breakDown, 'ACTIVE', 'STOPPED', 'Симуляция остановлена.'],
    ['a stopped run', recover, 'FAULTY', 'STOPPED', 'Симуляция остановлена.'],
  ] as const)(
    'rejects the command for %s',
    async (_name, command, mode, status, message) => {
      prisma.robotRuntimeState.findUniqueOrThrow.mockResolvedValue(
        createState(mode, status),
      );

      await expect(command()).rejects.toMatchObject({ status: 409, message });
      expectNothingSaved();
    },
  );

  it.each([
    [breakDown, 'ACTIVE', 'FAULTY', 'FAULTY'],
    [recover, 'FAULTY', 'ACTIVE', 'BUSY'],
  ] as const)(
    'announces the new state once it is saved',
    async (command, before, after, status) => {
      prisma.robotRuntimeState.findUniqueOrThrow
        .mockResolvedValueOnce(createState(before, 'RUNNING', 'task'))
        .mockResolvedValueOnce(createState(after, 'RUNNING', 'task'));
      prisma.$transaction.mockImplementation(
        async (work: (tx: typeof prisma) => Promise<unknown>) => {
          const result = await work(prisma);
          expect(feed.publish).not.toHaveBeenCalled();

          return result;
        },
      );

      await command();

      expect(feed.publish).toHaveBeenCalledExactlyOnceWith('run', {
        tick: 7,
        isCommand: true,
        events: [
          {
            event: 'robot.state_changed',
            runId: 'run',
            robotId: 'robot',
            tick: 7,
            phase: 'TO_PICKUP',
            mode: after,
            status,
            target: { x: 5, y: 6 },
            currentTaskId: 'task',
            carriedTaskId: null,
            hasCargo: false,
          },
        ],
      });
    },
  );

  it('announces nothing when the change is not saved', async () => {
    prisma.robotRuntimeState.findUniqueOrThrow.mockResolvedValue(
      createState('ACTIVE'),
    );
    prisma.$transaction.mockImplementation(
      async (work: (tx: typeof prisma) => Promise<unknown>) => {
        await work(prisma);
        throw new Error('commit');
      },
    );

    await expect(breakDown()).rejects.toThrow('commit');
    expect(feed.publish).not.toHaveBeenCalled();
  });

  it('looks only among the robots of the owner', async () => {
    prisma.robotRuntimeState.findFirst.mockResolvedValue(null);

    await expect(breakDown()).rejects.toMatchObject({
      status: 404,
      message: 'Робот не найден.',
    });
    expect(prisma.robotRuntimeState.findFirst.mock.calls[0]?.[0]).toMatchObject(
      {
        where: {
          simulationRunId: 'run',
          robotId: 'robot',
          simulationRun: { warehouse: { ownerId: OWNER_ID } },
        },
      },
    );
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it('gives up when the warehouse is gone by the time it is locked', async () => {
    prisma.$queryRaw.mockResolvedValue([]);

    await expect(recover()).rejects.toMatchObject({ status: 404 });
    expect(prisma.robotRuntimeState.findUniqueOrThrow).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it('reads the state only after locking the warehouse', async () => {
    prisma.robotRuntimeState.findUniqueOrThrow.mockResolvedValue(
      createState('ACTIVE'),
    );

    await breakDown();

    expect(prisma.$queryRaw.mock.calls[0]?.slice(1)).toEqual([
      WAREHOUSE_ID,
      OWNER_ID,
    ]);
    const [lock] = prisma.$queryRaw.mock.invocationCallOrder;
    const [read] =
      prisma.robotRuntimeState.findUniqueOrThrow.mock.invocationCallOrder;
    expect(lock).toBeLessThan(read ?? 0);
  });
});
