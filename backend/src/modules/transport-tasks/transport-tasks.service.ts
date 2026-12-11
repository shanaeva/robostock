import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  Prisma,
  TaskAssignment,
  TransportTask,
} from '../../generated/prisma/client.js';
import type { SimulationEventType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ACTIVE_RUN } from '../simulation/active-run.js';
import { loadGrid } from '../simulation/tick-storage.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import { chooseApproachCells } from './approach-cells.js';
import type {
  CreateTransportTaskInput,
  ListTransportTasksQuery,
  TransportTaskDetailsResponse,
  TransportTaskResponse,
  TransportTasksResponse,
} from './transport-tasks.schemas.js';

const WAREHOUSE_NOT_FOUND = 'Склад не найден.';
const TASK_NOT_FOUND = 'Задание не найдено.';

function toResponse(task: TransportTask): TransportTaskResponse {
  return {
    id: task.id,
    warehouseId: task.warehouseId,
    pickupPlatformId: task.pickupPlatformId,
    dropoffPlatformId: task.dropoffPlatformId,
    pickup: { x: task.pickupX, y: task.pickupY },
    dropoff: { x: task.dropoffX, y: task.dropoffY },
    status: task.status,
    assignedRobotId: task.assignedRobotId,
    errorReason: task.errorReason,
    createdByUserId: task.createdByUserId,
    createdAt: task.createdAt.toISOString(),
    completedAt: task.completedAt?.toISOString() ?? null,
  };
}

function toAssignmentResponse(
  assignment: TaskAssignment,
): TransportTaskDetailsResponse['assignment'] {
  return {
    id: assignment.id,
    taskId: assignment.taskId,
    robotId: assignment.robotId,
    simulationRunId: assignment.simulationRunId,
    status: assignment.status,
    assignedTick: Number(assignment.assignedTick),
    assignedAt: assignment.assignedAt.toISOString(),
    finishedAt: assignment.finishedAt?.toISOString() ?? null,
  };
}

async function findPlatform(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  id: string,
) {
  const platform = await tx.platform.findFirst({
    where: { id, warehouseId },
    select: { id: true, kind: true, x: true, y: true },
  });

  if (!platform) {
    throw new NotFoundException('Платформа не найдена.');
  }

  return platform;
}

async function saveEvent(
  tx: Prisma.TransactionClient,
  { id: taskId, warehouseId }: TransportTask,
  eventType: SimulationEventType,
): Promise<void> {
  const run = await tx.simulationRun.findFirst({
    where: { warehouseId, ...ACTIVE_RUN },
    select: { id: true, currentTick: true },
  });

  if (run) {
    await tx.simulationEvent.create({
      data: {
        simulationRunId: run.id,
        taskId,
        tick: run.currentTick,
        eventType,
      },
    });
  }
}

@Injectable()
export class TransportTasksService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(
    ownerId: string,
    warehouseId: string,
    input: CreateTransportTaskInput,
  ): Promise<TransportTaskResponse> {
    return runWarehouseTransaction(this.prisma, async (tx) => {
      const warehouse = await lockOwnedWarehouse(tx, warehouseId, ownerId);

      if (!warehouse) {
        throw new NotFoundException(WAREHOUSE_NOT_FOUND);
      }
      const pickup = await findPlatform(
        tx,
        warehouseId,
        input.pickupPlatformId,
      );
      const dropoff = await findPlatform(
        tx,
        warehouseId,
        input.dropoffPlatformId,
      );

      if (pickup.kind !== 'receiving') {
        throw new UnprocessableEntityException(
          'Забирать груз можно только с приёмочной платформы.',
        );
      }

      if (dropoff.kind !== 'shipping') {
        throw new UnprocessableEntityException(
          'Отвозить груз можно только на отгрузочную платформу.',
        );
      }
      const grid = await loadGrid(tx, warehouseId, warehouse);
      const cells = chooseApproachCells(grid, pickup, dropoff);

      if (!cells) {
        throw new UnprocessableEntityException(
          'К платформам нельзя подъехать: рядом нет свободных клеток или между ними нет пути.',
        );
      }
      const task = await tx.transportTask.create({
        data: {
          warehouseId,
          pickupPlatformId: pickup.id,
          dropoffPlatformId: dropoff.id,
          pickupX: cells.pickup.x,
          pickupY: cells.pickup.y,
          dropoffX: cells.dropoff.x,
          dropoffY: cells.dropoff.y,
          createdByUserId: ownerId,
        },
      });
      await saveEvent(tx, task, 'TASK_CREATED');

      return toResponse(task);
    });
  }

  cancel(ownerId: string, taskId: string): Promise<TransportTaskResponse> {
    return runWarehouseTransaction(this.prisma, async (tx) => {
      const owned = await tx.transportTask.findFirst({
        where: { id: taskId, warehouse: { ownerId } },
        select: { warehouseId: true },
      });

      if (
        !owned ||
        !(await lockOwnedWarehouse(tx, owned.warehouseId, ownerId))
      ) {
        throw new NotFoundException(TASK_NOT_FOUND);
      }
      const { status } = await tx.transportTask.findUniqueOrThrow({
        where: { id: taskId },
        select: { status: true },
      });

      if (status !== 'QUEUED') {
        throw new ConflictException(
          'Отменить можно только задание, которое ещё в очереди.',
        );
      }

      const task = await tx.transportTask.update({
        where: { id: taskId },
        data: { status: 'CANCELLED' },
      });
      await saveEvent(tx, task, 'TASK_CANCELLED');

      return toResponse(task);
    });
  }

  async list(
    ownerId: string,
    warehouseId: string,
    { status, limit, cursor }: ListTransportTasksQuery,
  ): Promise<TransportTasksResponse> {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, ownerId },
      select: { id: true },
    });

    if (!warehouse) {
      throw new NotFoundException(WAREHOUSE_NOT_FOUND);
    }
    const tasks = await this.prisma.transportTask.findMany({
      where: {
        warehouseId,
        ...(status !== undefined && { status }),
        ...(cursor !== undefined &&
          (await this.findAfterCursor(warehouseId, cursor))),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    const page = tasks.slice(0, limit);
    const last = tasks.length > limit ? page.at(-1) : undefined;

    return { items: page.map(toResponse), nextCursor: last?.id ?? null };
  }

  async get(
    ownerId: string,
    taskId: string,
  ): Promise<TransportTaskDetailsResponse> {
    const task = await this.prisma.transportTask.findFirst({
      where: { id: taskId, warehouse: { ownerId } },
      include: { assignments: { where: { status: 'ACTIVE' } } },
    });

    if (!task) {
      throw new NotFoundException(TASK_NOT_FOUND);
    }
    const [assignment] = task.assignments;

    return {
      ...toResponse(task),
      assignment: assignment ? toAssignmentResponse(assignment) : null,
    };
  }

  private async findAfterCursor(
    warehouseId: string,
    id: string,
  ): Promise<Prisma.TransportTaskWhereInput> {
    const cursor = await this.prisma.transportTask.findFirst({
      where: { id, warehouseId },
      select: { id: true, createdAt: true },
    });

    if (!cursor) {
      throw new BadRequestException();
    }

    return {
      OR: [
        { createdAt: { gt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { gt: cursor.id } },
      ],
    };
  }
}
