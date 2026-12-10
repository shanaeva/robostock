import { describe, expect, it } from 'vitest';
import {
  listSimulationRunsQuerySchema,
  startSimulationSchema,
} from './simulation.schemas.js';

const RUN_ID = '11111111-1111-4111-8111-111111111111';

describe('startSimulationSchema', () => {
  it.each([undefined, {}])('defaults to 500 ms per tick (%#)', (input) => {
    expect(startSimulationSchema.parse(input)).toEqual({ tickDurationMs: 500 });
  });

  it.each([50, 51, 4999, 5000])('accepts %i ms per tick', (tickDurationMs) => {
    expect(startSimulationSchema.parse({ tickDurationMs })).toEqual({
      tickDurationMs,
    });
  });

  it.each([
    { tickDurationMs: 49 },
    { tickDurationMs: 5001 },
    { tickDurationMs: 0 },
    { tickDurationMs: -500 },
    { tickDurationMs: 500.5 },
    { tickDurationMs: '500' },
    { tickDurationMs: null },
    { unknown: true },
    null,
    [],
    'start',
  ])('rejects %j', (input) => {
    expect(startSimulationSchema.safeParse(input).success).toBe(false);
  });
});

describe('listSimulationRunsQuerySchema', () => {
  it('defaults to the first 50 runs', () => {
    expect(listSimulationRunsQuerySchema.parse({})).toEqual({ limit: 50 });
  });

  it.each([
    ['1', 1],
    ['200', 200],
  ])('accepts a limit of %s with a cursor', (limit, expected) => {
    expect(
      listSimulationRunsQuerySchema.parse({ limit, cursor: RUN_ID }),
    ).toEqual({ limit: expected, cursor: RUN_ID });
  });

  it.each([
    { limit: '0' },
    { limit: '201' },
    { limit: '-1' },
    { limit: '1.5' },
    { limit: 'all' },
    { limit: ['1', '2'] },
    { cursor: '' },
    { cursor: 'next' },
    { cursor: [RUN_ID, RUN_ID] },
    { page: '2' },
  ])('rejects %j', (input) => {
    expect(listSimulationRunsQuerySchema.safeParse(input).success).toBe(false);
  });
});
