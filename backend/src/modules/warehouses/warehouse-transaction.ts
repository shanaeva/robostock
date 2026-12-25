import { ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';

// 400 sequential statements can exceed Prisma's 5 s default.
const TRANSACTION_OPTIONS = { timeout: 10_000, maxWait: 2_000 } as const;

interface WarehouseRow {
  width: number;
  height: number;
}

// P2028: no free connection within maxWait, or the transaction expired.
// 55P03: lock_timeout. Nothing was committed, so the request can be retried.
function isBusyError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  if (error.code === 'P2028') {
    return true;
  }
  const meta = error.meta as
    { driverAdapterError?: { cause?: { originalCode?: unknown } } } | undefined;

  return meta?.driverAdapterError?.cause?.originalCode === '55P03';
}

export async function runWarehouseTransaction<T>(
  prisma: PrismaService,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  try {
    return await prisma.$transaction(work, TRANSACTION_OPTIONS);
  } catch (error) {
    if (isBusyError(error)) {
      throw new ServiceUnavailableException();
    }

    throw error;
  }
}

export async function lockOwnedWarehouse(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  ownerId: string,
): Promise<WarehouseRow | null> {
  // Must stay below the pg driver's 5 s query_timeout, which would otherwise
  // abort the wait on the client side with a generic error.
  await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;

  // Every map edit locks the warehouse row first. Cell occupancy spans four
  // tables, which no unique constraint can cover, so edits of one warehouse
  // are serialized here. The default READ COMMITTED isolation is required:
  // statements after the lock must see what the previous holder committed.
  // NO KEY UPDATE still conflicts with DELETE and UPDATE of the warehouse
  // but not with foreign-key checks of other rows. Filtering by owner keeps
  // another user's warehouse from being locked.
  const [warehouse] = await tx.$queryRaw<WarehouseRow[]>`
      SELECT width, height
      FROM warehouses
      WHERE id = ${warehouseId}::uuid AND "ownerId" = ${ownerId}::uuid
      FOR NO KEY UPDATE
    `;

  return warehouse ?? null;
}
