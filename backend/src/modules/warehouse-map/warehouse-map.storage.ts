import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { hasActiveRun } from '../simulation/active-run.js';
import { loadReservedCells } from '../transport-tasks/reserved-cells.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import type { ObjectChange, ObjectOperation } from './warehouse-map.schemas.js';
import type {
  WarehouseMapStorage,
  WarehouseMapTransaction,
} from './warehouse-map.service.js';
import type { WarehouseMapState } from './warehouse-map.validator.js';

type MoveObjectChange = Extract<ObjectChange, { type: 'move' }>;

class PrismaWarehouseMapTransaction implements WarehouseMapTransaction {
  constructor(private readonly tx: Prisma.TransactionClient) {}

  async loadWarehouseMap(
    warehouseId: string,
    ownerId: string,
  ): Promise<WarehouseMapState | null> {
    const warehouse = await lockOwnedWarehouse(this.tx, warehouseId, ownerId);

    if (!warehouse) {
      return null;
    }
    const where = { warehouseId };
    const select = { id: true, x: true, y: true } as const;
    const [obstacles, stations, robots, platforms] = await Promise.all([
      this.tx.obstacle.findMany({ where, select }),
      this.tx.station.findMany({ where, select }),
      this.tx.robot.findMany({
        where,
        select: { ...select, assignedTask: { select: { id: true } } },
      }),
      this.tx.platform.findMany({
        where,
        select: {
          ...select,
          kind: true,
          _count: { select: { pickupTasks: true, dropoffTasks: true } },
        },
      }),
    ]);
    const reservedCells = await loadReservedCells(this.tx, warehouseId);
    const unfinishedTasks = await this.tx.transportTask.findMany({
      where: { warehouseId, status: { in: ['QUEUED', 'IN_PROGRESS'] } },
      select: { pickupPlatformId: true, dropoffPlatformId: true },
    });
    const busyPlatforms = new Set(
      unfinishedTasks.flatMap(({ pickupPlatformId, dropoffPlatformId }) => [
        pickupPlatformId,
        dropoffPlatformId,
      ]),
    );

    return {
      width: warehouse.width,
      height: warehouse.height,
      reservedCells,
      objects: [
        ...obstacles.map((o) => ({ ...o, objectType: 'obstacle' as const })),
        ...stations.map((o) => ({ ...o, objectType: 'station' as const })),
        ...robots.map(({ assignedTask, ...o }) => ({
          ...o,
          objectType: 'robot' as const,
          hasUnfinishedTask: assignedTask !== null,
        })),
        ...platforms.map(({ kind, _count, ...o }) => ({
          ...o,
          objectType: kind,
          hasUnfinishedTask: busyPlatforms.has(o.id),
          hasTasks: _count.pickupTasks + _count.dropoffTasks > 0,
        })),
      ],
    };
  }

  hasActiveSimulation(warehouseId: string): Promise<boolean> {
    return hasActiveRun(this.tx, warehouseId);
  }

  async applyOperations(
    warehouseId: string,
    operations: readonly ObjectChange[],
  ): Promise<void> {
    // Strictly sequential: the validator frees and reuses cells in this order.
    for (const operation of operations) {
      if (operation.type === 'moveGroup') {
        // Validation checked the group's final cells under the warehouse lock.
        // Defer per-table uniqueness only while members exchange positions.
        await this.tx
          .$executeRaw`SET CONSTRAINTS "obstacles_warehouseId_x_y_key", "stations_warehouseId_x_y_key", "robots_warehouseId_x_y_key", "platforms_warehouseId_x_y_key" DEFERRED`;
        for (const move of operation.moves) {
          await this.apply(warehouseId, { type: 'move', ...move });
        }
        await this.tx
          .$executeRaw`SET CONSTRAINTS "obstacles_warehouseId_x_y_key", "stations_warehouseId_x_y_key", "robots_warehouseId_x_y_key", "platforms_warehouseId_x_y_key" IMMEDIATE`;
      } else {
        await this.apply(warehouseId, operation);
      }
    }
  }

  async touchWarehouse(warehouseId: string): Promise<void> {
    await this.tx.warehouse.update({
      where: { id: warehouseId },
      data: { updatedAt: new Date() },
    });
  }

  private async apply(
    warehouseId: string,
    operation: ObjectOperation,
  ): Promise<void> {
    const { tx } = this;

    if (operation.type === 'create') {
      const { x, y, objectId: id } = operation;

      switch (operation.objectType) {
        case 'obstacle':
          await tx.obstacle.create({
            data: {
              id,
              warehouseId,
              x,
              y,
              quarterTurns: operation.quarterTurns ?? 0,
            },
          });
          break;
        case 'receiving':
        case 'shipping':
          await tx.platform.create({
            data: {
              id,
              warehouseId,
              x,
              y,
              kind: operation.objectType,
              quarterTurns: operation.quarterTurns ?? 0,
            },
          });
          break;
        case 'station':
          await tx.station.create({
            data: {
              id,
              warehouseId,
              x,
              y,
              name: operation.name,
              direction: operation.direction,
            },
          });
          break;
        case 'robot':
          await tx.robot.create({
            data: { id, warehouseId, x, y, name: operation.name },
          });
          break;
      }

      return;
    }

    // The validator guarantees the object exists in this warehouse, so any
    // other count means the map changed under the lock: abort the batch.
    const where = { id: operation.objectId, warehouseId };
    let count: number;

    if (operation.type === 'delete') {
      ({ count } = await this.deleteOne(operation.objectType, where));
    } else if (operation.type === 'rotate') {
      if (operation.objectType === 'station') {
        ({ count } = await tx.station.updateMany({
          where,
          data: { direction: operation.direction },
        }));
      } else if (operation.objectType === 'obstacle') {
        ({ count } = await tx.obstacle.updateMany({
          where,
          data: { quarterTurns: operation.quarterTurns },
        }));
      } else {
        ({ count } = await tx.platform.updateMany({
          where: { ...where, kind: operation.objectType },
          data: { quarterTurns: operation.quarterTurns },
        }));
      }
    } else {
      const data = { x: operation.x, y: operation.y };
      ({ count } = await this.moveOne(operation.objectType, where, data));
    }

    if (count !== 1) {
      throw new Error('Map object disappeared during the transaction');
    }
  }

  private deleteOne(
    objectType: ObjectOperation['objectType'],
    where: { id: string; warehouseId: string },
  ): Promise<Prisma.BatchPayload> {
    switch (objectType) {
      case 'obstacle':
        return this.tx.obstacle.deleteMany({ where });
      case 'station':
        return this.tx.station.deleteMany({ where });
      case 'robot':
        return this.tx.robot.deleteMany({ where });
      case 'receiving':
      case 'shipping':
        return this.tx.platform.deleteMany({
          where: { ...where, kind: objectType },
        });
    }
  }

  private moveOne(
    objectType: MoveObjectChange['objectType'],
    where: { id: string; warehouseId: string },
    data: { x: number; y: number },
  ): Promise<Prisma.BatchPayload> {
    switch (objectType) {
      case 'obstacle':
        return this.tx.obstacle.updateMany({ where, data });
      case 'station':
        return this.tx.station.updateMany({ where, data });
      case 'robot':
        return this.tx.robot.updateMany({ where, data });
      case 'receiving':
      case 'shipping':
        return this.tx.platform.updateMany({
          where: { ...where, kind: objectType },
          data,
        });
    }
  }
}

@Injectable()
export class PrismaWarehouseMapStorage implements WarehouseMapStorage {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async runInTransaction<T>(
    work: (transaction: WarehouseMapTransaction) => Promise<T>,
  ): Promise<T> {
    try {
      return await runWarehouseTransaction(this.prisma, (tx) =>
        work(new PrismaWarehouseMapTransaction(tx)),
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Map object conflicts with existing data');
      }

      throw error;
    }
  }
}
