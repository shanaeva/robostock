import type { Prisma } from '../../generated/prisma/client.js';

export const WAREHOUSE_IN_SIMULATION =
  'Склад нельзя изменить, пока идёт симуляция. Сначала остановите её.';

export const ACTIVE_RUN = {
  status: { in: ['RUNNING', 'PAUSED'] },
} satisfies Prisma.SimulationRunWhereInput;

export async function hasActiveRun(
  tx: Prisma.TransactionClient,
  warehouseId: string,
): Promise<boolean> {
  const run = await tx.simulationRun.findFirst({
    where: { warehouseId, ...ACTIVE_RUN },
    select: { id: true },
  });

  return run !== null;
}
