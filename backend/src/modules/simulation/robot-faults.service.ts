import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  lockOwnedWarehouse,
  runWarehouseTransaction,
} from '../warehouses/warehouse-transaction.js';
import { SimulationFeedService } from './simulation-feed.service.js';
import { robotState, toRobotState } from './simulation-robots.service.js';
import { toRobotView } from './stream-messages.js';

interface RobotInRun {
  runId: string;
  robotId: string;
}

export const toBreakdownAlert = (
  robotId: string,
  name: string,
  taskId: string | null,
) =>
  ({
    robotId,
    taskId,
    category: 'ROBOT_BREAKDOWN',
    severity: 'CRITICAL',
    message: `Робот «${name}» неисправен.`,
  }) as const;

@Injectable()
export class RobotFaultsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SimulationFeedService) private readonly feed: SimulationFeedService,
  ) {}

  breakDown(ownerId: string, target: RobotInRun): Promise<void> {
    return this.change(ownerId, target, async (tx, state) => {
      if (state.mode === 'FAULTY') {
        throw new ConflictException('Робот уже неисправен.');
      }
      const { runId: simulationRunId, robotId } = target;
      const taskId = state.robot.assignedTask?.id ?? null;
      const tick = state.simulationRun.currentTick;

      await tx.robotRuntimeState.update({
        where: { simulationRunId_robotId: { simulationRunId, robotId } },
        data: {
          mode: 'FAULTY',
          waitReason: null,
          waitingSinceTick: null,
          updatedTick: tick,
        },
      });
      await tx.alert.create({
        data: {
          ...toBreakdownAlert(robotId, state.robot.name, taskId),
          simulationRunId,
          createdTick: tick,
        },
      });
      await tx.simulationEvent.create({
        data: {
          simulationRunId,
          robotId,
          taskId,
          tick,
          eventType: 'ROBOT_BREAKDOWN',
        },
      });
    });
  }

  recover(ownerId: string, target: RobotInRun): Promise<void> {
    return this.change(ownerId, target, async (tx, state) => {
      if (state.mode !== 'FAULTY') {
        throw new ConflictException('Робот исправен.');
      }
      const { runId: simulationRunId, robotId } = target;
      const tick = state.simulationRun.currentTick;

      await tx.robotRuntimeState.update({
        where: { simulationRunId_robotId: { simulationRunId, robotId } },
        data: { mode: 'ACTIVE', updatedTick: tick },
      });
      await tx.route.updateMany({
        where: { simulationRunId, robotId, status: 'ACTIVE' },
        data: { status: 'REPLACED' },
      });
      await tx.alert.updateMany({
        where: { simulationRunId, robotId, status: 'OPEN' },
        data: { status: 'RESOLVED', resolvedAt: new Date() },
      });
      await tx.simulationEvent.create({
        data: {
          simulationRunId,
          robotId,
          taskId: state.robot.assignedTask?.id ?? null,
          tick,
          eventType: 'ROBOT_RECOVERED',
        },
      });
    });
  }

  private async change(
    ownerId: string,
    { runId, robotId }: RobotInRun,
    apply: (
      tx: Prisma.TransactionClient,
      state: Awaited<ReturnType<typeof this.findState>>,
    ) => Promise<void>,
  ): Promise<void> {
    const update = await runWarehouseTransaction(this.prisma, async (tx) => {
      const owned = await tx.robotRuntimeState.findFirst({
        where: {
          simulationRunId: runId,
          robotId,
          simulationRun: { warehouse: { ownerId } },
        },
        select: { simulationRun: { select: { warehouseId: true } } },
      });

      if (
        !owned ||
        !(await lockOwnedWarehouse(
          tx,
          owned.simulationRun.warehouseId,
          ownerId,
        ))
      ) {
        throw new NotFoundException('Робот не найден.');
      }
      const state = await this.findState(tx, runId, robotId);

      if (state.simulationRun.status === 'STOPPED') {
        throw new ConflictException('Симуляция остановлена.');
      }
      await apply(tx, state);
      const changed = await tx.robotRuntimeState.findUniqueOrThrow({
        where: {
          simulationRunId_robotId: { simulationRunId: runId, robotId },
        },
        select: robotState,
      });
      const tick = Number(state.simulationRun.currentTick);

      return {
        tick,
        isCommand: true,
        events: [
          {
            event: 'robot.state_changed' as const,
            runId,
            robotId,
            tick,
            ...toRobotView(toRobotState(changed)),
          },
        ],
      };
    });
    this.feed.publish(runId, update);
  }

  private findState(
    tx: Prisma.TransactionClient,
    simulationRunId: string,
    robotId: string,
  ) {
    return tx.robotRuntimeState.findUniqueOrThrow({
      where: { simulationRunId_robotId: { simulationRunId, robotId } },
      select: {
        mode: true,
        simulationRun: { select: { status: true, currentTick: true } },
        robot: {
          select: { name: true, assignedTask: { select: { id: true } } },
        },
      },
    });
  }
}
