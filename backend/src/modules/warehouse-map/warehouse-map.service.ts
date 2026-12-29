import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { WAREHOUSE_IN_SIMULATION } from '../simulation/active-run.js';
import type { ObjectChange } from './warehouse-map.schemas.js';
import {
  validateObjectChanges,
  type OperationFailureReason,
  type ValidationFailure,
  type WarehouseMapState,
} from './warehouse-map.validator.js';

export interface WarehouseMapTransaction {
  loadWarehouseMap(
    warehouseId: string,
    ownerId: string,
  ): Promise<WarehouseMapState | null>;
  hasActiveSimulation(warehouseId: string): Promise<boolean>;
  applyOperations(
    warehouseId: string,
    operations: readonly ObjectChange[],
  ): Promise<void>;
  touchWarehouse(warehouseId: string): Promise<void>;
}

export interface WarehouseMapStorage {
  runInTransaction<T>(
    work: (transaction: WarehouseMapTransaction) => Promise<T>,
  ): Promise<T>;
}

export const WAREHOUSE_MAP_STORAGE = Symbol('WAREHOUSE_MAP_STORAGE');

const operationFailureMessages: Record<OperationFailureReason, string> = {
  ID_ALREADY_EXISTS: 'Map object ID already exists',
  NOT_FOUND: 'Map object not found',
  OUT_OF_BOUNDS: 'Coordinates are outside the map',
  CELL_OCCUPIED: 'Cell is already occupied',
  STATION_HAS_ADJACENT_ROBOT:
    'Station cannot be deleted while a robot is adjacent to it',
  CELL_RESERVED_BY_TASK: 'Cell is reserved by an unfinished task',
  ROBOT_HAS_UNFINISHED_TASK:
    'Robot cannot be deleted while it has an unfinished task',
  PLATFORM_HAS_UNFINISHED_TASK:
    'Platform cannot be moved while it has an unfinished task',
  PLATFORM_HAS_TASKS:
    'Platform cannot be deleted while transport tasks refer to it',
};

function toHttpException(failure: ValidationFailure): Error {
  if (failure.reason === 'ROBOT_NOT_ADJACENT_TO_STATION') {
    const prefix =
      failure.index === undefined ? '' : `Change ${String(failure.index)}: `;

    return new UnprocessableEntityException(
      `${prefix}Robot at (${String(failure.x)}, ${String(failure.y)}) must be adjacent to a station`,
    );
  }

  const message = `Change ${String(failure.index)}: ${operationFailureMessages[failure.reason]}`;

  if (failure.reason === 'ID_ALREADY_EXISTS') {
    return new ConflictException(message);
  }

  return failure.reason === 'NOT_FOUND'
    ? new NotFoundException(message)
    : new UnprocessableEntityException(message);
}

@Injectable()
export class WarehouseMapService {
  constructor(
    @Inject(WAREHOUSE_MAP_STORAGE)
    private readonly storage: WarehouseMapStorage,
  ) {}

  applyChanges(
    warehouseId: string,
    ownerId: string,
    changes: readonly ObjectChange[],
  ): Promise<void> {
    return this.storage.runInTransaction(async (transaction) => {
      const map = await transaction.loadWarehouseMap(warehouseId, ownerId);

      if (!map) {
        // Same answer as Warehouse Management for missing and foreign ids.
        throw new NotFoundException('Склад не найден.');
      }

      if (await transaction.hasActiveSimulation(warehouseId)) {
        throw new ConflictException(WAREHOUSE_IN_SIMULATION);
      }

      const result = validateObjectChanges(map, changes);

      if (!result.valid) {
        throw toHttpException(result.failure);
      }

      if (result.operations.length === 0) {
        return;
      }

      await transaction.applyOperations(warehouseId, result.operations);
      await transaction.touchWarehouse(warehouseId);
    });
  }
}
