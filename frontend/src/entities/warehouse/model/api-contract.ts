import { z } from 'zod';
import {
  WAREHOUSE_NAME_MIN_LENGTH,
  WAREHOUSE_NAME_MAX_LENGTH,
} from './constants';

const positiveInteger = z.number().min(1).refine(Number.isInteger);

// WarehouseSummary / WarehouseList from OpenAPI 0.3.0-draft. No role field.
export const warehouseSummarySchema = z.object({
  id: z.uuid(),
  name: z
    .string()
    .min(WAREHOUSE_NAME_MIN_LENGTH)
    .max(WAREHOUSE_NAME_MAX_LENGTH),
  width: positiveInteger,
  height: positiveInteger,
});

export const warehouseListSchema = z.object({
  list: z.array(warehouseSummarySchema),
  total: z.number().min(0).refine(Number.isInteger),
  page: positiveInteger,
  limit: positiveInteger,
});

export const warehouseCreatedSchema = z.object({ warehouseId: z.uuid() });

export const warehouseErrorSchema = z.object({
  statusCode: z.number().int().min(400).max(599),
  message: z.string(),
});

export type WarehouseSummary = z.infer<typeof warehouseSummarySchema>;
export type WarehouseListDto = z.infer<typeof warehouseListSchema>;

const mapObjectSchema = z.object({
  id: z.uuid(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
});
const orientedObjectSchema = mapObjectSchema.extend({
  quarterTurns: z.number().int().min(0).max(3),
});
export const warehouseDetailsSchema = warehouseSummarySchema.extend({
  width: z.number().int().min(1).max(500),
  height: z.number().int().min(1).max(500),
  obstacles: z.array(orientedObjectSchema),
  platforms: z.array(
    orientedObjectSchema.extend({ kind: z.enum(['receiving', 'shipping']) }),
  ),
  stations: z.array(
    mapObjectSchema.extend({
      name: z.string().min(1).max(100),
      direction: z.enum(['north', 'east', 'south', 'west']),
    }),
  ),
  robots: z.array(mapObjectSchema.extend({ name: z.string().min(1).max(100) })),
});
export type WarehouseDetails = z.infer<typeof warehouseDetailsSchema>;
