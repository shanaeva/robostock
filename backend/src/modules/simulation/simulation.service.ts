import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma, SimulationRun } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import { ACTIVE_RUN, hasActiveRun } from './active-run.js';
import type {
  ListSimulationRunsQuery,
  SimulationRunResponse,
  SimulationRunsResponse,
  StartSimulationInput,
} from './simulation.schemas.js';
import { toBreakdownAlert } from './robot-faults.service.js';
import { createInitialState, findStartProblem } from './simulation.start.js';
import { SimulationRunnerService } from './simulation-runner.service.js';
import { stopRun } from './stop-run.js';

const WAREHOUSE_NOT_FOUND = 'Склад не найден.';
const RUN_NOT_FOUND = 'Симуляция не найдена.';

const cell = { select: { x: true, y: true } } as const;

const startingWarehouse = {
  width: true,
  height: true,
  obstacles: cell,
  stations: cell,
  platforms: cell,
  robots: {
    select: {
      id: true,
      name: true,
      x: true,
      y: true,
      carriedTaskId: true,
      assignedTask: {
        select: {
          id: true,
          pickupX: true,
          pickupY: true,
          dropoffX: true,
          dropoffY: true,
        },
      },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.WarehouseSelect;

function toResponse(run: SimulationRun): SimulationRunResponse {
  return {
    id: run.id,
    warehouseId: run.warehouseId,
    status: run.status,
    tickDurationMs: run.tickDurationMs,
    currentTick: Number(run.currentTick),
    startedAt: run.startedAt.toISOString(),
    endedAt: run.endedAt?.toISOString() ?? null,
  };
}

@Injectable()
export class SimulationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SimulationRunnerService)
    private readonly runner: SimulationRunnerService,
  ) {}

  async start(
    ownerId: string,
    warehouseId: string,
    { tickDurationMs }: StartSimulationInput,
  ): Promise<SimulationRunResponse> {
    const started = await runWarehouseTransaction(this.prisma, async (tx) => {
      if (!(await lockOwnedWarehouse(tx, warehouseId, ownerId))) {
        throw new NotFoundException(WAREHOUSE_NOT_FOUND);
      }

      if (await hasActiveRun(tx, warehouseId)) {
        throw new ConflictException('На складе уже есть активная симуляция.');
      }
      const warehouse = await tx.warehouse.findUniqueOrThrow({
        where: { id: warehouseId },
        select: startingWarehouse,
      });
      const problem = findStartProblem(warehouse);

      if (problem !== null) {
        throw new UnprocessableEntityException(problem);
      }
      const lastRun = await tx.simulationRun.findFirst({
        where: { warehouseId },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        select: {
          robotStates: { where: { mode: 'FAULTY' }, select: { robotId: true } },
        },
      });
      const faultyIds = new Set(
        lastRun?.robotStates.map(({ robotId }) => robotId),
      );
      const faultyRobots = warehouse.robots.filter(({ id }) =>
        faultyIds.has(id),
      );
      const run = await tx.simulationRun.create({
        data: {
          warehouseId,
          tickDurationMs,
          robotStates: {
            createMany: {
              data: warehouse.robots.map((robot) => ({
                ...createInitialState(robot),
                ...(faultyIds.has(robot.id) && { mode: 'FAULTY' as const }),
              })),
            },
          },
          taskAssignments: {
            createMany: {
              data: warehouse.robots.flatMap(({ id, assignedTask }) =>
                assignedTask
                  ? [{ robotId: id, taskId: assignedTask.id, assignedTick: 0 }]
                  : [],
              ),
            },
          },
          events: { create: { tick: 0, eventType: 'SIMULATION_STARTED' } },
          ...(faultyRobots.length > 0 && {
            alerts: {
              createMany: {
                data: faultyRobots.map(({ id, name, assignedTask }) => ({
                  ...toBreakdownAlert(id, name, assignedTask?.id ?? null),
                  createdTick: 0,
                })),
              },
            },
          }),
        },
      });

      return toResponse(run);
    });
    this.runTicks(ownerId, started);

    return started;
  }

  pause(ownerId: string, runId: string): Promise<SimulationRunResponse> {
    return this.changeRun(ownerId, runId, async (tx, run) => {
      if (run.status !== 'RUNNING') {
        throw new ConflictException(
          'Приостановить можно только запущенную симуляцию.',
        );
      }

      return tx.simulationRun.update({
        where: { id: runId },
        data: {
          status: 'PAUSED',
          events: {
            create: { tick: run.currentTick, eventType: 'SIMULATION_PAUSED' },
          },
        },
      });
    });
  }

  async resume(ownerId: string, runId: string): Promise<SimulationRunResponse> {
    const resumed = await this.changeRun(ownerId, runId, async (tx, run) => {
      if (run.status !== 'PAUSED') {
        throw new ConflictException(
          'Продолжить можно только приостановленную симуляцию.',
        );
      }

      return tx.simulationRun.update({
        where: { id: runId },
        data: {
          status: 'RUNNING',
          events: {
            create: { tick: run.currentTick, eventType: 'SIMULATION_RESUMED' },
          },
        },
      });
    });
    this.runTicks(ownerId, resumed);

    return resumed;
  }

  stop(ownerId: string, runId: string): Promise<SimulationRunResponse> {
    return this.changeRun(ownerId, runId, async (tx, run) => {
      if (run.status === 'STOPPED') {
        throw new ConflictException('Симуляция уже остановлена.');
      }

      return stopRun(tx, run);
    });
  }

  async get(ownerId: string, runId: string): Promise<SimulationRunResponse> {
    const run = await this.prisma.simulationRun.findFirst({
      where: { id: runId, warehouse: { ownerId } },
    });

    if (!run) {
      throw new NotFoundException(RUN_NOT_FOUND);
    }

    return toResponse(run);
  }

  async getActive(
    ownerId: string,
    warehouseId: string,
  ): Promise<SimulationRunResponse> {
    const run = await this.prisma.simulationRun.findFirst({
      where: { warehouseId, warehouse: { ownerId }, ...ACTIVE_RUN },
    });

    if (!run) {
      throw new NotFoundException(
        'Склад не найден или на нём нет активной симуляции.',
      );
    }

    return toResponse(run);
  }

  async list(
    ownerId: string,
    warehouseId: string,
    { limit, cursor }: ListSimulationRunsQuery,
  ): Promise<SimulationRunsResponse> {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, ownerId },
      select: { id: true },
    });

    if (!warehouse) {
      throw new NotFoundException(WAREHOUSE_NOT_FOUND);
    }

    if (cursor !== undefined) {
      const cursorRun = await this.prisma.simulationRun.findFirst({
        where: { id: cursor, warehouseId },
        select: { id: true },
      });

      if (!cursorRun) {
        throw new BadRequestException();
      }
    }
    const runs = await this.prisma.simulationRun.findMany({
      where: { warehouseId },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor !== undefined && { cursor: { id: cursor }, skip: 1 }),
    });
    const page = runs.slice(0, limit);
    const last = runs.length > limit ? page.at(-1) : undefined;

    return { items: page.map(toResponse), nextCursor: last?.id ?? null };
  }

  private runTicks(
    ownerId: string,
    { id: runId, warehouseId, tickDurationMs }: SimulationRunResponse,
  ): void {
    this.runner.start({ runId, warehouseId, ownerId, tickDurationMs });
  }

  private changeRun(
    ownerId: string,
    runId: string,
    change: (
      tx: Prisma.TransactionClient,
      run: SimulationRun,
    ) => Promise<SimulationRun>,
  ): Promise<SimulationRunResponse> {
    return runWarehouseTransaction(this.prisma, async (tx) => {
      const owned = await tx.simulationRun.findFirst({
        where: { id: runId, warehouse: { ownerId } },
        select: { warehouseId: true },
      });

      if (
        !owned ||
        !(await lockOwnedWarehouse(tx, owned.warehouseId, ownerId))
      ) {
        throw new NotFoundException(RUN_NOT_FOUND);
      }
      const run = await tx.simulationRun.findUniqueOrThrow({
        where: { id: runId },
      });

      return toResponse(await change(tx, run));
    });
  }
}
