import { assert, expect, it } from 'vitest';
import { fitScale, maxScale, zoom } from './viewport';

it('fits the maximum warehouse without magnifying small maps', () => {
  expect(fitScale({ columns: 500, rows: 500 }, 800, 400)).toBeCloseTo(
    392 / 16016,
    6,
  );
  expect(fitScale({ columns: 3, rows: 4 }, 800, 400)).toBe(1);
});
it('matches the 20 by 20 board with monitoring collapsed and expanded', () => {
  const grid = { columns: 20, rows: 20 };
  expect(fitScale(grid, 704, 664)).toBe(1);
  expect(Math.round(fitScale(grid, 704, 448) * 100)).toBe(67);
});
it('keeps the cursor anchored after panning and resets offsets at fit', () => {
  const next = zoom({ x: 10, y: 15, scale: 1 }, 2, 0.5, { x: 40, y: 20 });
  expect(next).toEqual({ x: -20, y: 10, scale: 2 });
  assert(next);
  expect(zoom(next, 10, 0.5)?.scale).toBe(maxScale);
  expect(zoom(next, 0.1, 0.5)).toBeNull();
});

it.each([1.25, 1.2])(
  'restores automatic fit after zooming by %s and back',
  (factor) => {
    const fit = fitScale({ columns: 20, rows: 20 }, 704, 448);
    const enlarged = zoom({ scale: fit, x: 0, y: 0 }, factor, fit);
    assert(enlarged);
    expect(zoom(enlarged, 1 / factor, fit)).toBeNull();
  },
);
