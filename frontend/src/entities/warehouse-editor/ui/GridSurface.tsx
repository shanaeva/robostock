import type { Graphics } from 'pixi.js';
import { useCallback } from 'react';
import { CELL_SIZE, WALL_OUTSET } from './constants';
import './elements/drawing';

type GridSurfaceProps = { width: number; height: number; scale: number };

export function GridSurface({ width, height, scale }: GridSurfaceProps) {
  const draw = useCallback(
    (graphics: Graphics) => {
      graphics
        .clear()
        .roundRect(
          -WALL_OUTSET,
          -WALL_OUTSET,
          width + 2 * WALL_OUTSET,
          height + 2 * WALL_OUTSET,
          8,
        )
        .fill(0x94a3b8)
        .rect(0, 0, width, height)
        .fill(0xffffff);

      if (CELL_SIZE * scale < 3) {
        return;
      }

      for (let x = CELL_SIZE; x < width; x += CELL_SIZE) {
        graphics.moveTo(x, 0).lineTo(x, height);
      }
      for (let y = CELL_SIZE; y < height; y += CELL_SIZE) {
        graphics.moveTo(0, y).lineTo(width, y);
      }
      graphics.stroke({ color: 0xe5e5e5, width: 1 / scale });
    },
    [width, height, scale],
  );

  return <pixiGraphics draw={draw} />;
}
