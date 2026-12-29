import { z } from 'zod';
import {
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  SimulationEventType,
} from '../../generated/prisma/enums.js';
import { simulationRunIdSchema } from './simulation.schemas.js';

const tickSchema = z.number().int().min(0);
const tickQuerySchema = z.coerce.number().int().min(0).optional();
const pageQuery = {
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.uuid().optional(),
};

export const listEventsQuerySchema = z.strictObject({
  robotId: z.uuid().optional(),
  taskId: z.uuid().optional(),
  eventType: z.enum(SimulationEventType).optional(),
  fromTick: tickQuerySchema,
  toTick: tickQuerySchema,
  ...pageQuery,
});

export const listAlertsQuerySchema = z.strictObject({
  status: z.enum(AlertStatus).optional(),
  category: z.enum(AlertCategory).optional(),
  severity: z.enum(AlertSeverity).optional(),
  ...pageQuery,
});

const simulationEventSchema = z
  .object({
    id: z.uuid(),
    simulationRunId: simulationRunIdSchema,
    robotId: z.uuid().nullable(),
    taskId: z.uuid().nullable(),
    tick: tickSchema,
    eventType: z.enum(SimulationEventType),
    payload: z.record(z.string(), z.unknown()).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'SimulationEvent' });

const alertSchema = z
  .object({
    id: z.uuid(),
    simulationRunId: simulationRunIdSchema,
    robotId: z.uuid().nullable(),
    taskId: z.uuid().nullable(),
    category: z.enum(AlertCategory),
    severity: z.enum(AlertSeverity),
    message: z.string(),
    status: z.enum(AlertStatus),
    createdTick: tickSchema,
    createdAt: z.iso.datetime(),
    resolvedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Alert' });

export const eventsResponseSchema = z
  .object({
    items: z.array(simulationEventSchema),
    nextCursor: z.uuid().nullable(),
  })
  .meta({ id: 'SimulationEventList' });

export const alertsResponseSchema = z
  .object({ items: z.array(alertSchema), nextCursor: z.uuid().nullable() })
  .meta({ id: 'AlertList' });

export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
export type ListAlertsQuery = z.infer<typeof listAlertsQuerySchema>;
export type EventsResponse = z.infer<typeof eventsResponseSchema>;
export type AlertsResponse = z.infer<typeof alertsResponseSchema>;
