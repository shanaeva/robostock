import { describe, expect, it } from 'vitest';
import {
  listAlertsQuerySchema,
  listEventsQuerySchema,
} from './simulation-monitoring.schemas.js';

const id = '11111111-1111-4111-8111-111111111111';

describe('listEventsQuerySchema', () => {
  it.each([
    [{}, { limit: 50 }],
    [
      { fromTick: '0', toTick: '7', limit: '200' },
      { fromTick: 0, toTick: 7, limit: 200 },
    ],
    [
      { robotId: id, taskId: id, eventType: 'ROBOT_LOADED', cursor: id },
      {
        robotId: id,
        taskId: id,
        eventType: 'ROBOT_LOADED',
        cursor: id,
        limit: 50,
      },
    ],
  ])('accepts %o', (query, expected) => {
    expect(listEventsQuerySchema.parse(query)).toEqual(expected);
  });

  it.each([
    [{ limit: '0' }],
    [{ limit: '201' }],
    [{ fromTick: '-1' }],
    [{ toTick: '1.5' }],
    [{ robotId: 'x' }],
    [{ taskId: 'x' }],
    [{ eventType: 'robot.moved' }],
    [{ cursor: 'x' }],
    [{ status: 'OPEN' }],
  ])('rejects %o', (query) => {
    expect(listEventsQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('listAlertsQuerySchema', () => {
  it.each([
    [{}, { limit: 50 }],
    [
      {
        status: 'OPEN',
        category: 'DEADLOCK',
        severity: 'CRITICAL',
        limit: '1',
        cursor: id,
      },
      {
        status: 'OPEN',
        category: 'DEADLOCK',
        severity: 'CRITICAL',
        limit: 1,
        cursor: id,
      },
    ],
  ])('accepts %o', (query, expected) => {
    expect(listAlertsQuerySchema.parse(query)).toEqual(expected);
  });

  it.each([
    [{ status: 'CLOSED' }],
    [{ category: 'FIRE' }],
    [{ severity: 'LOW' }],
    [{ limit: 'x' }],
    [{ cursor: 'x' }],
    [{ robotId: id }],
  ])('rejects %o', (query) => {
    expect(listAlertsQuerySchema.safeParse(query).success).toBe(false);
  });
});
