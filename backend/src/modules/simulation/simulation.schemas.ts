import { z } from 'zod';
import { warehouseIdSchema } from '../warehouses/warehouses.schemas.js';

export const simulationRunIdSchema = z.uuid();

const tickDurationMsSchema = z.number().int().min(50).max(5000);

export const startSimulationSchema = z
  .strictObject({ tickDurationMs: tickDurationMsSchema.default(500) })
  .prefault({})
  .meta({ id: 'StartSimulation', examples: [{ tickDurationMs: 500 }] });

export const listSimulationRunsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: simulationRunIdSchema.optional(),
});

export const simulationRunSchema = z
  .object({
    id: simulationRunIdSchema,
    warehouseId: warehouseIdSchema,
    status: z.enum(['RUNNING', 'PAUSED', 'STOPPED']),
    tickDurationMs: tickDurationMsSchema,
    currentTick: z.number().int().min(0),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'SimulationRun' });

export const simulationRunsResponseSchema = z
  .object({
    items: z.array(simulationRunSchema),
    nextCursor: simulationRunIdSchema.nullable(),
  })
  .meta({ id: 'SimulationRunList' });

export type StartSimulationInput = z.infer<typeof startSimulationSchema>;
export type ListSimulationRunsQuery = z.infer<
  typeof listSimulationRunsQuerySchema
>;
export type SimulationRunResponse = z.infer<typeof simulationRunSchema>;
export type SimulationRunsResponse = z.infer<
  typeof simulationRunsResponseSchema
>;
