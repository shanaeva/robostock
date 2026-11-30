import { z } from 'zod';

// Structural validation only. Map bounds (0..width-1 / 0..height-1), cell
// occupancy, ownership and object existence are checked by the service layer.
export const warehouseIdSchema = z.uuid();

const objectIdSchema = z.uuid();

// PostgreSQL text cannot store NUL characters.
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((name) => !name.includes('\0'));

// Intentionally no .min()/.max(): out-of-map integers (including negative
// ones) must reach the service so it can answer 422 instead of 400.
const coordinateSchema = z.number().int();

const directionSchema = z.enum(['north', 'south', 'east', 'west']);
const quarterTurnsSchema = z.number().int().min(0).max(3);
const objectTypeSchema = z.enum([
  'obstacle',
  'station',
  'robot',
  'receiving',
  'shipping',
]);

export const MAX_CHANGES_PER_BATCH = 400;

const createObstacleChangeSchema = z
  .strictObject({
    type: z.literal('create'),
    objectId: objectIdSchema,
    objectType: z.literal('obstacle'),
    quarterTurns: quarterTurnsSchema.optional(),
    x: coordinateSchema,
    y: coordinateSchema,
  })
  .meta({ id: 'CreateObstacleChange' });

const createStationChangeSchema = z
  .strictObject({
    type: z.literal('create'),
    objectId: objectIdSchema,
    objectType: z.literal('station'),
    name: nameSchema,
    x: coordinateSchema,
    y: coordinateSchema,
    direction: directionSchema,
  })
  .meta({ id: 'CreateStationChange' });

const createRobotChangeSchema = z
  .strictObject({
    type: z.literal('create'),
    objectId: objectIdSchema,
    objectType: z.literal('robot'),
    name: nameSchema,
    x: coordinateSchema,
    y: coordinateSchema,
  })
  .meta({ id: 'CreateRobotChange' });

const createPlatformChangeSchema = z
  .strictObject({
    type: z.literal('create'),
    objectId: objectIdSchema,
    objectType: z.enum(['receiving', 'shipping']),
    x: coordinateSchema,
    y: coordinateSchema,
    quarterTurns: quarterTurnsSchema.optional(),
  })
  .meta({ id: 'CreatePlatformChange' });

export const createObjectChangeSchema = z
  .discriminatedUnion('objectType', [
    createObstacleChangeSchema,
    createStationChangeSchema,
    createRobotChangeSchema,
    createPlatformChangeSchema,
  ])
  .meta({ id: 'CreateObjectChange' });

export const deleteObjectChangeSchema = z
  .strictObject({
    type: z.literal('delete'),
    objectType: objectTypeSchema,
    objectId: objectIdSchema,
  })
  .meta({ id: 'DeleteObjectChange' });

export const moveObjectChangeSchema = z
  .strictObject({
    type: z.literal('move'),
    objectType: objectTypeSchema,
    objectId: objectIdSchema,
    x: coordinateSchema,
    y: coordinateSchema,
  })
  .meta({ id: 'MoveObjectChange' });

const rotateObjectChangeSchema = z
  .discriminatedUnion('objectType', [
    z.strictObject({
      type: z.literal('rotate'),
      objectType: z.literal('station'),
      objectId: objectIdSchema,
      direction: directionSchema,
    }),
    z.strictObject({
      type: z.literal('rotate'),
      objectType: z.enum(['obstacle', 'receiving', 'shipping']),
      objectId: objectIdSchema,
      quarterTurns: quarterTurnsSchema,
    }),
  ])
  .meta({ id: 'RotateObjectChange' });

export const objectOperationSchema = z
  .discriminatedUnion('type', [
    createObjectChangeSchema,
    deleteObjectChangeSchema,
    moveObjectChangeSchema,
    rotateObjectChangeSchema,
  ])
  .meta({ id: 'ObjectOperation' });

const moveGroupSchema = z
  .strictObject({
    type: z.literal('moveGroup'),
    moves: z
      .array(moveObjectChangeSchema.omit({ type: true }))
      .min(1)
      .max(MAX_CHANGES_PER_BATCH)
      .refine(
        (moves) =>
          new Set(moves.map((move) => move.objectId.toLowerCase())).size ===
          moves.length,
        'An object can appear only once in a moveGroup',
      ),
  })
  .meta({ id: 'MoveGroupChange' });

export const objectChangeSchema = z
  .discriminatedUnion('type', [objectOperationSchema, moveGroupSchema])
  .meta({ id: 'ObjectChange' });

export const batchObjectChangesSchema = z
  .strictObject({
    changes: z.array(objectChangeSchema).min(1).max(MAX_CHANGES_PER_BATCH),
  })
  .refine(
    ({ changes }) =>
      changes.reduce(
        (count, change) =>
          count + (change.type === 'moveGroup' ? change.moves.length : 1),
        0,
      ) <= MAX_CHANGES_PER_BATCH,
    'A batch can affect at most 400 objects across its operations',
  )
  .meta({
    id: 'BatchObjectChanges',
    examples: [
      {
        changes: [
          {
            type: 'create',
            objectType: 'obstacle',
            objectId: '11111111-1111-4111-8111-111111111111',
            x: 3,
            y: 4,
          },
          {
            type: 'move',
            objectType: 'station',
            objectId: '33333333-3333-4333-8333-333333333333',
            x: 7,
            y: 9,
          },
        ],
      },
    ],
  });

export type ObjectChange = z.infer<typeof objectChangeSchema>;
export type ObjectOperation = z.infer<typeof objectOperationSchema>;
export type BatchObjectChangesInput = z.infer<typeof batchObjectChangesSchema>;
