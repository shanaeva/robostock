import { describe, expect, it } from 'vitest';
import { listRobotStatesQuerySchema } from './simulation-robots.schemas.js';

describe('listRobotStatesQuerySchema', () => {
  it.each([
    {},
    { status: 'FREE' },
    { status: 'BUSY' },
    { status: 'WAITING' },
    { status: 'FAULTY' },
  ])('accepts %o', (query) => {
    expect(listRobotStatesQuerySchema.parse(query)).toEqual(query);
  });

  it.each([
    { status: 'IDLE' },
    { status: 'free' },
    { status: '' },
    { status: ['FREE', 'BUSY'] },
    { limit: '1' },
  ])('rejects %o', (query) => {
    expect(listRobotStatesQuerySchema.safeParse(query).success).toBe(false);
  });
});
