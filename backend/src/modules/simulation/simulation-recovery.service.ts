import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import { ACTIVE_RUN } from './active-run.js';
import { stopRun } from './stop-run.js';

@Injectable()
export class SimulationRecoveryService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SimulationRecoveryService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    const interruptedRuns = await this.prisma.simulationRun.findMany({
      where: ACTIVE_RUN,
      select: {
        id: true,
        warehouseId: true,
        warehouse: { select: { ownerId: true } },
      },
    });

    for (const { id, warehouseId, warehouse } of interruptedRuns) {
      try {
        await this.recover(id, warehouseId, warehouse.ownerId);
        this.logger.warn(`Simulation run ${id} was stopped after a restart.`);
      } catch (error) {
        const reason = error instanceof Error ? error.name : typeof error;
        this.logger.error(
          `Simulation run ${id} was not recovered (${reason}). Its warehouse stays locked.`,
        );
      }
    }
  }

  private recover(
    runId: string,
    warehouseId: string,
    ownerId: string,
  ): Promise<void> {
    return runWarehouseTransaction(this.prisma, async (tx) => {
      await lockOwnedWarehouse(tx, warehouseId, ownerId);
      const run = await tx.simulationRun.findFirst({
        where: { id: runId, ...ACTIVE_RUN },
      });

      if (run) {
        await stopRun(tx, run, { reason: 'SERVER_RESTART' });
      }
    });
  }
}
