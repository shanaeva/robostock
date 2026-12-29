import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationRobotsService } from './simulation-robots.service.js';

const OWNER_ID = 'owner';
const RUN_ID = 'run';
const ROBOT_ID = 'robot';

const row = {
  robotId: ROBOT_ID,
  x: 3,
  y: 4,
  targetX: null,
  targetY: null,
  phase: 'IDLE',
  mode: 'ACTIVE',
  waitReason: null,
  waitingSinceTick: null,
  updatedTick: 0n,
  robot: { name: 'R-1', carriedTaskId: null, assignedTask: null },
};
const response = {
  robotId: ROBOT_ID,
  name: 'R-1',
  position: { x: 3, y: 4 },
  mode: 'ACTIVE',
  status: 'FREE',
  phase: 'IDLE',
  currentTaskId: null,
  carriedTaskId: null,
  hasCargo: false,
  target: null,
  waitReason: null,
  waitingSinceTick: null,
  updatedTick: 0,
};

describe('SimulationRobotsService', () => {
  const prisma = {
    simulationRun: { findFirst: vi.fn() },
    robotRuntimeState: { findFirst: vi.fn() },
    route: { findFirst: vi.fn() },
  };
  const service = new SimulationRobotsService(prisma as never);

  beforeEach(() => {
    prisma.simulationRun.findFirst.mockReset().mockResolvedValue({
      robotStates: [row, { ...row, robotId: 'other', phase: 'TO_PICKUP' }],
    });
    prisma.robotRuntimeState.findFirst.mockReset().mockResolvedValue(row);
    prisma.route.findFirst.mockReset().mockResolvedValue(null);
  });

  describe('get', () => {
    const get = () => service.get(OWNER_ID, RUN_ID, ROBOT_ID);

    it('describes a robot that has never moved', async () => {
      await expect(get()).resolves.toEqual(response);
      expect(
        prisma.robotRuntimeState.findFirst.mock.calls[0]?.[0],
      ).toMatchObject({
        where: {
          simulationRunId: RUN_ID,
          robotId: ROBOT_ID,
          simulationRun: { warehouse: { ownerId: OWNER_ID } },
        },
      });
    });

    it('describes a robot that waits with cargo', async () => {
      prisma.robotRuntimeState.findFirst.mockResolvedValue({
        ...row,
        targetX: 0,
        targetY: 9,
        phase: 'TO_DROPOFF',
        mode: 'WAITING',
        waitReason: 'CELL_OCCUPIED',
        waitingSinceTick: 0n,
        updatedTick: 12n,
        robot: {
          name: 'R-1',
          carriedTaskId: 'task',
          assignedTask: { id: 'task' },
        },
      });

      await expect(get()).resolves.toEqual({
        ...response,
        target: { x: 0, y: 9 },
        phase: 'TO_DROPOFF',
        mode: 'WAITING',
        status: 'WAITING',
        waitReason: 'CELL_OCCUPIED',
        waitingSinceTick: 0,
        updatedTick: 12,
        currentTaskId: 'task',
        carriedTaskId: 'task',
        hasCargo: true,
      });
    });

    it.each([
      ['ACTIVE', 'IDLE', 'FREE'],
      ['ACTIVE', 'TO_PICKUP', 'BUSY'],
      ['ACTIVE', 'LOADING', 'BUSY'],
      ['ACTIVE', 'TO_DROPOFF', 'BUSY'],
      ['ACTIVE', 'UNLOADING', 'BUSY'],
      ['WAITING', 'TO_PICKUP', 'WAITING'],
      ['WAITING', 'IDLE', 'WAITING'],
      ['FAULTY', 'TO_PICKUP', 'FAULTY'],
      ['FAULTY', 'IDLE', 'FAULTY'],
    ])('shows %s %s as %s', async (mode, phase, status) => {
      prisma.robotRuntimeState.findFirst.mockResolvedValue({
        ...row,
        mode,
        phase,
      });

      await expect(get()).resolves.toMatchObject({ status });
    });

    it('rejects an unknown or foreign robot', async () => {
      prisma.robotRuntimeState.findFirst.mockResolvedValue(null);

      await expect(get()).rejects.toMatchObject({
        status: 404,
        message: 'Робот не найден.',
      });
    });
  });

  describe('list', () => {
    const list = (status?: 'FREE' | 'BUSY' | 'WAITING') =>
      service.list(OWNER_ID, RUN_ID, { status });

    it('returns every robot without a filter', async () => {
      const { items } = await list();

      expect(items.map(({ robotId }) => robotId)).toEqual([ROBOT_ID, 'other']);
      expect(prisma.simulationRun.findFirst.mock.calls[0]?.[0]).toMatchObject({
        where: { id: RUN_ID, warehouse: { ownerId: OWNER_ID } },
      });
    });

    it.each([
      ['FREE', [ROBOT_ID]],
      ['BUSY', ['other']],
      ['WAITING', []],
    ] as const)('filters by %s', async (status, ids) => {
      const { items } = await list(status);

      expect(items.map(({ robotId }) => robotId)).toEqual(ids);
    });

    it('rejects an unknown or foreign run', async () => {
      prisma.simulationRun.findFirst.mockResolvedValue(null);

      await expect(list()).rejects.toMatchObject({
        status: 404,
        message: 'Симуляция не найдена.',
      });
    });
  });

  describe('getRoute', () => {
    const getRoute = () => service.getRoute(OWNER_ID, RUN_ID, ROBOT_ID);

    it('returns the active route', async () => {
      const route = {
        id: 'route',
        robotId: ROBOT_ID,
        assignmentId: null,
        currentStep: 1,
        algorithm: 'BFS',
        status: 'ACTIVE',
        steps: [{ stepNumber: 0, x: 3, y: 4 }],
      };
      prisma.route.findFirst.mockResolvedValue({
        ...route,
        targetX: 0,
        targetY: 9,
        createdTick: 5n,
      });

      await expect(getRoute()).resolves.toEqual({
        ...route,
        target: { x: 0, y: 9 },
        createdTick: 5,
      });
      expect(prisma.route.findFirst.mock.calls[0]?.[0]).toMatchObject({
        where: {
          simulationRunId: RUN_ID,
          robotId: ROBOT_ID,
          status: 'ACTIVE',
          simulationRun: { warehouse: { ownerId: OWNER_ID } },
        },
      });
    });

    it('rejects a robot without an active route', async () => {
      await expect(getRoute()).rejects.toMatchObject({
        status: 404,
        message: 'Робот не найден или у него нет активного маршрута.',
      });
    });
  });
});
