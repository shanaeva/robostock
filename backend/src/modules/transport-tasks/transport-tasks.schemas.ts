import { z } from 'zod';
import { warehouseIdSchema } from '../warehouses/warehouses.schemas.js';

export const transportTaskIdSchema = z.uuid();

const platformIdSchema = z.uuid();
const pointSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
});
const transportTaskStatusSchema = z.enum([
  'QUEUED',
  'IN_PROGRESS',
  'COMPLETED',
  'ERROR',
  'CANCELLED',
]);

export const createTransportTaskSchema = z
  .strictObject({
    pickupPlatformId: platformIdSchema,
    dropoffPlatformId: platformIdSchema,
  })
  .meta({
    id: 'CreateTransportTask',
    examples: [
      {
        pickupPlatformId: '11111111-1111-4111-8111-111111111111',
        dropoffPlatformId: '22222222-2222-4222-8222-222222222222',
      },
    ],
  });

export const listTransportTasksQuerySchema = z.strictObject({
  status: transportTaskStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: transportTaskIdSchema.optional(),
});

export const transportTaskSchema = z
  .object({
    id: transportTaskIdSchema,
    warehouseId: warehouseIdSchema,
    pickupPlatformId: platformIdSchema.nullable(),
    dropoffPlatformId: platformIdSchema.nullable(),
    pickup: pointSchema,
    dropoff: pointSchema,
    status: transportTaskStatusSchema,
    assignedRobotId: z.uuid().nullable(),
    errorReason: z.string().nullable(),
    createdByUserId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    completedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'TransportTask' });

const taskAssignmentSchema = z
  .object({
    id: z.uuid(),
    taskId: transportTaskIdSchema,
    robotId: z.uuid(),
    simulationRunId: z.uuid(),
    status: z.enum(['ACTIVE', 'COMPLETED', 'CANCELLED']),
    assignedTick: z.number().int().min(0),
    assignedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'TaskAssignment' });

export const transportTaskDetailsSchema = transportTaskSchema
  .extend({ assignment: taskAssignmentSchema.nullable() })
  .meta({ id: 'TransportTaskDetails' });

export const transportTasksResponseSchema = z
  .object({
    items: z.array(transportTaskSchema),
    nextCursor: transportTaskIdSchema.nullable(),
  })
  .meta({ id: 'TransportTaskList' });

export type CreateTransportTaskInput = z.infer<
  typeof createTransportTaskSchema
>;
export type ListTransportTasksQuery = z.infer<
  typeof listTransportTasksQuerySchema
>;
export type TransportTaskResponse = z.infer<typeof transportTaskSchema>;
export type TransportTaskDetailsResponse = z.infer<
  typeof transportTaskDetailsSchema
>;
export type TransportTasksResponse = z.infer<
  typeof transportTasksResponseSchema
>;
