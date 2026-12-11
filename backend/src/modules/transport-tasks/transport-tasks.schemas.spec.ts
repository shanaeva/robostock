import { describe, expect, it } from 'vitest';
import {
  createTransportTaskSchema,
  listTransportTasksQuerySchema,
} from './transport-tasks.schemas.js';

const pickupPlatformId = '11111111-1111-4111-8111-111111111111';
const dropoffPlatformId = '22222222-2222-4222-8222-222222222222';

describe('createTransportTaskSchema', () => {
  it('accepts two platforms', () => {
    const input = { pickupPlatformId, dropoffPlatformId };

    expect(createTransportTaskSchema.parse(input)).toEqual(input);
  });

  it.each([
    [{}],
    [{ pickupPlatformId }],
    [{ dropoffPlatformId }],
    [{ pickupPlatformId: null, dropoffPlatformId }],
    [{ pickupPlatformId, dropoffPlatformId: null }],
    [{ pickupPlatformId: 'x', dropoffPlatformId }],
    [{ pickup: { x: 1, y: 1 }, dropoff: { x: 2, y: 2 } }],
    [{ pickupPlatformId, dropoffPlatformId, pickup: { x: 1, y: 1 } }],
    [null],
  ])('rejects %o', (input) => {
    expect(createTransportTaskSchema.safeParse(input).success).toBe(false);
  });
});

describe('listTransportTasksQuerySchema', () => {
  it('returns 50 tasks by default', () => {
    expect(listTransportTasksQuerySchema.parse({})).toEqual({ limit: 50 });
  });

  it.each([
    [{ limit: '1' }, { limit: 1 }],
    [{ limit: '200' }, { limit: 200 }],
    [
      { status: 'QUEUED', cursor: pickupPlatformId },
      { status: 'QUEUED', cursor: pickupPlatformId, limit: 50 },
    ],
  ])('accepts %o', (query, expected) => {
    expect(listTransportTasksQuerySchema.parse(query)).toEqual(expected);
  });

  it.each([
    [{ limit: '0' }],
    [{ limit: '201' }],
    [{ status: 'DONE' }],
    [{ cursor: 'x' }],
    [{ page: '1' }],
  ])('rejects %o', (query) => {
    expect(listTransportTasksQuerySchema.safeParse(query).success).toBe(false);
  });
});
