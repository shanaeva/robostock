import { z } from 'zod';

export const robotIdSchema = z.uuid();

const coordinateSchema = z.number().int().min(0);
const tickSchema = z.number().int().min(0);
const pointSchema = z.object({ x: coordinateSchema, y: coordinateSchema });
const robotStatusSchema = z.enum(['FREE', 'BUSY', 'WAITING', 'FAULTY']);

export const listRobotStatesQuerySchema = z.strictObject({
  status: robotStatusSchema.optional(),
});

export const robotStateSchema = z
  .object({
    robotId: robotIdSchema,
    name: z.string(),
    position: pointSchema,
    mode: z.enum(['ACTIVE', 'WAITING', 'FAULTY']),
    status: robotStatusSchema,
    phase: z.enum([
      'IDLE',
      'TO_PICKUP',
      'LOADING',
      'TO_DROPOFF',
      'UNLOADING',
      'RETURNING_TO_CHARGER',
      'PARKED',
    ]),
    currentTaskId: z.uuid().nullable(),
    carriedTaskId: z.uuid().nullable(),
    hasCargo: z.boolean(),
    target: pointSchema.nullable(),
    waitReason: z
      .enum([
        'CELL_OCCUPIED',
        'SWAP_CONFLICT',
        'CYCLE_REJECTED',
        'NO_PATH',
        'FAULTY_ROBOT_BLOCKING',
        'LOWER_PRIORITY',
      ])
      .nullable(),
    waitingSinceTick: tickSchema.nullable(),
    updatedTick: tickSchema,
  })
  .meta({ id: 'RobotState' });

export const robotStatesResponseSchema = z
  .object({ items: z.array(robotStateSchema) })
  .meta({ id: 'RobotStateList' });

export const robotRouteSchema = z
  .object({
    id: z.uuid(),
    robotId: robotIdSchema,
    assignmentId: z.uuid().nullable(),
    target: pointSchema,
    currentStep: z.number().int().min(0),
    algorithm: z.enum(['BFS', 'A_STAR', 'COOPERATIVE_A_STAR']),
    status: z.enum(['ACTIVE', 'REPLACED', 'COMPLETED']),
    createdTick: tickSchema,
    steps: z.array(
      z.object({
        stepNumber: z.number().int().min(0),
        x: coordinateSchema,
        y: coordinateSchema,
      }),
    ),
  })
  .meta({ id: 'RobotRoute' });

export type ListRobotStatesQuery = z.infer<typeof listRobotStatesQuerySchema>;
export type RobotStateResponse = z.infer<typeof robotStateSchema>;
export type RobotStatesResponse = z.infer<typeof robotStatesResponseSchema>;
export type RobotRouteResponse = z.infer<typeof robotRouteSchema>;
