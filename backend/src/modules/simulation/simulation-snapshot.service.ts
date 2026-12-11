import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { robotState, toRobotState } from './simulation-robots.service.js';
import { toRobotView, type SnapshotMessage } from './stream-messages.js';

@Injectable()
export class SimulationSnapshotService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async load(runId: string): Promise<SnapshotMessage> {
    const run = await this.prisma.$transaction(
      (tx) =>
        tx.simulationRun.findUniqueOrThrow({
          where: { id: runId },
          select: {
            currentTick: true,
            tickDurationMs: true,
            robotStates: { select: robotState, orderBy: { robotId: 'asc' } },
          },
        }),
      { isolationLevel: 'RepeatableRead' },
    );

    return {
      event: 'simulation.snapshot',
      runId,
      tick: Number(run.currentTick),
      tickDurationMs: run.tickDurationMs,
      robots: run.robotStates.map((row) => {
        const state = toRobotState(row);

        return {
          robotId: state.robotId,
          position: state.position,
          ...toRobotView(state),
        };
      }),
    };
  }
}
