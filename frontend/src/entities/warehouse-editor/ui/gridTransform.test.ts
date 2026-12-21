import { expect, it } from 'vitest';
import { gridTransform } from './gridTransform';

it('centers the editor grid without enlarging small warehouses', () => {
  expect(gridTransform({ width: 800, height: 600 }, 400, 200)).toEqual({
    scale: 1,
    x: 200,
    y: 200,
  });
});

it('fits the editor grid with walls and margins on the limiting axis', () => {
  expect(gridTransform({ width: 418, height: 600 }, 800, 400)).toEqual({
    scale: 0.5,
    x: 9,
    y: 200,
  });
  expect(gridTransform({ width: 800, height: 218 }, 800, 400)).toEqual({
    scale: 0.5,
    x: 200,
    y: 9,
  });
});

it('applies dispatcher offsets relative to the scaled center', () => {
  expect(
    gridTransform({ width: 800, height: 600 }, 400, 200, {
      scale: 2,
      x: -30,
      y: 20,
    }),
  ).toEqual({ scale: 2, x: -30, y: 120 });
});
