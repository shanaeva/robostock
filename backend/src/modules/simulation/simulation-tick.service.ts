import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import { loadReservedCells } from '../transport-tasks/reserved-cells.js';
import { loadQueuedTasks } from './delivery-storage.js';
import { isBlocked, isFree, runDeliveryTick } from './engine/deliveries.js';
import { loadGrid, loadRobots, saveTick } from './tick-storage.js';

export interface RunningSimulation {
  runId: string;
  warehouseId: string;
  ownerId: string;
  tickDurationMs: number;
}

@Injectable()
export class SimulationTickService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  tick({
    runId,
    warehouseId,
    ownerId,
  }: Omit<RunningSimulation, 'tickDurationMs'>): Promise<boolean> {
    return runWarehouseTransaction(this.prisma, async (tx) => {
      const warehouse = await lockOwnedWarehouse(tx, warehouseId, ownerId);
      const run = await tx.simulationRun.findFirst({
        where: { id: runId, status: 'RUNNING' },
        select: { currentTick: true },
      });

      if (!warehouse || !run) {
        return false;
      }
      const tick = Number(run.currentTick) + 1;
      const grid = await loadGrid(tx, warehouseId, warehouse);
      const robots = await loadRobots(tx, runId);
      const queuedTasks = robots.some(isFree)
        ? await loadQueuedTasks(tx, warehouseId)
        : [];
      const reservedCells = robots.some(isBlocked)
        ? await loadReservedCells(tx, warehouseId)
        : [];
      const world = { tick, grid, robots, queuedTasks, reservedCells };
      await saveTick(tx, runId, tick, runDeliveryTick(world));

      return true;
    });
  }
}
