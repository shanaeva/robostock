import type { Prisma, SimulationRun } from '../../generated/prisma/client.js';

export async function stopRun(
  tx: Prisma.TransactionClient,
  { id, currentTick }: Pick<SimulationRun, 'id' | 'currentTick'>,
  payload?: Prisma.InputJsonObject,
): Promise<SimulationRun> {
  const endedAt = new Date();
  const activeInRun = { simulationRunId: id, status: 'ACTIVE' } as const;

  await tx.$executeRaw`
    UPDATE robots
    SET x = state.x, y = state.y
    FROM robot_runtime_states AS state
    WHERE state."robotId" = robots.id AND state."simulationRunId" = ${id}::uuid
  `;
  await tx.taskAssignment.updateMany({
    where: activeInRun,
    data: { status: 'CANCELLED', finishedAt: endedAt },
  });
  await tx.route.updateMany({
    where: activeInRun,
    data: { status: 'REPLACED' },
  });
  await tx.alert.updateMany({
    where: { simulationRunId: id, status: 'OPEN' },
    data: { status: 'RESOLVED', resolvedAt: endedAt },
  });

  return tx.simulationRun.update({
    where: { id },
    data: {
      status: 'STOPPED',
      endedAt,
      events: {
        create: {
          tick: currentTick,
          eventType: 'SIMULATION_STOPPED',
          ...(payload && { payload }),
        },
      },
    },
  });
}
