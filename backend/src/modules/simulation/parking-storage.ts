import type { Prisma } from '../../generated/prisma/client.js';
import type { Cell } from './engine/grid.js';
import type { EngineRobot } from './engine/robot-state.js';

export function loadStations(
  tx: Prisma.TransactionClient,
  warehouseId: string,
): Promise<Cell[]> {
  return tx.station.findMany({
    where: { warehouseId },
    select: { x: true, y: true },
    orderBy: { id: 'asc' },
  });
}

export async function saveAbandonedTrips(
  tx: Prisma.TransactionClient,
  simulationRunId: string,
  robots: readonly EngineRobot[],
): Promise<void> {
  if (robots.length === 0) {
    return;
  }

  await tx.route.updateMany({
    where: {
      simulationRunId,
      robotId: { in: robots.map(({ id }) => id) },
      status: 'ACTIVE',
    },
    data: { status: 'REPLACED' },
  });
}
