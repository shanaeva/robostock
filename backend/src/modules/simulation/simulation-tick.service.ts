import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import { loadReservedCells } from '../transport-tasks/reserved-cells.js';
import { loadQueuedTasks } from './delivery-storage.js';
import { SimulationFeedService } from './simulation-feed.service.js';
import { toStreamEvents } from './stream-messages.js';
import { isBlocked, isFree, runDeliveryTick } from './engine/deliveries.js';
import { getParkingDelayTicks, needsParking } from './engine/parking.js';
import { loadStations } from './parking-storage.js';
import { loadGrid, loadRobots, saveTick } from './tick-storage.js';

export interface RunningSimulation {
  runId: string;
  warehouseId: string;
  ownerId: string;
  tickDurationMs: number;
}

@Injectable()
export class SimulationTickService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SimulationFeedService) private readonly feed: SimulationFeedService,
  ) {}

  async tick({
    runId,
    warehouseId,
    ownerId,
  }: Omit<RunningSimulation, 'tickDurationMs'>): Promise<boolean> {
    const update = await runWarehouseTransaction(this.prisma, async (tx) => {
      const warehouse = await lockOwnedWarehouse(tx, warehouseId, ownerId);
      const run = await tx.simulationRun.findFirst({
        where: { id: runId, status: 'RUNNING' },
        select: { currentTick: true, tickDurationMs: true },
      });

      if (!warehouse || !run) {
        return null;
      }
      const tick = Number(run.currentTick) + 1;
      const grid = await loadGrid(tx, warehouseId, warehouse);
      const robots = await loadRobots(tx, runId);
      const queuedTasks = robots.some(isFree)
        ? await loadQueuedTasks(tx, warehouseId)
        : [];
      const parkingDelayTicks = getParkingDelayTicks(run.tickDurationMs);
      const isParking = robots.some((robot) =>
        needsParking(robot, tick, parkingDelayTicks),
      );
      const reservedCells =
        isParking || robots.some(isBlocked)
          ? await loadReservedCells(tx, warehouseId)
          : [];
      const stations = isParking ? await loadStations(tx, warehouseId) : [];
      const result = runDeliveryTick({
        tick,
        grid,
        robots,
        queuedTasks,
        reservedCells,
        stations,
        parkingDelayTicks,
      });
      await saveTick(tx, runId, tick, result);

      return { tick, events: toStreamEvents(runId, tick, robots, result) };
    });

    if (update) {
      this.feed.publish(runId, update);
    }

    return update !== null;
  }
}
