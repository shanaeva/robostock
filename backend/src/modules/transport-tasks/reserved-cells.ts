import type { Prisma } from '../../generated/prisma/client.js';
import type { Cell } from '../simulation/engine/grid.js';

export function loadReservedCells(
  tx: Prisma.TransactionClient,
  warehouseId: string,
): Promise<Cell[]> {
  return tx.$queryRaw<Cell[]>`
    SELECT DISTINCT cell.x, cell.y
    FROM transport_tasks AS task
    LEFT JOIN robots AS carrier ON carrier."carriedTaskId" = task.id
    CROSS JOIN LATERAL (
      VALUES
        (task."pickupX", task."pickupY", carrier.id IS NULL),
        (task."dropoffX", task."dropoffY", TRUE)
    ) AS cell(x, y, "isNeeded")
    WHERE task."warehouseId" = ${warehouseId}::uuid
      AND task.status IN ('QUEUED', 'IN_PROGRESS')
      AND cell."isNeeded"
  `;
}
