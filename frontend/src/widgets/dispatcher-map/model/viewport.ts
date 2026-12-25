import {
  CELL_SIZE,
  WALL_OUTSET,
  type GridSize,
} from '@/entities/warehouse-editor';

export type View = { scale: number; x: number; y: number };
// Dispatcher v2 uses 32 px cells at 100%, while the editor draws at CELL_SIZE.
export const baseScale = 32 / CELL_SIZE;
export const maxScale = 4;

export function fitScale(
  { columns, rows }: GridSize,
  width: number,
  height: number,
) {
  const padding = 2 * WALL_OUTSET;
  const gutter = 8;

  return Math.min(
    1,
    Math.max(1, width - gutter) / ((columns * CELL_SIZE + padding) * baseScale),
    Math.max(1, height - gutter) / ((rows * CELL_SIZE + padding) * baseScale),
  );
}

export function zoom(
  view: View,
  factor: number,
  fit: number,
  anchor = { x: 0, y: 0 },
) {
  const scale = Math.min(maxScale, Math.max(fit, view.scale * factor));

  // Returning to fit restores automatic resizing on subsequent viewport changes.
  if (scale <= fit * (1 + Number.EPSILON)) {
    return null;
  }
  const ratio = scale / view.scale;

  return {
    scale,
    x: anchor.x + (view.x - anchor.x) * ratio,
    y: anchor.y + (view.y - anchor.y) * ratio,
  };
}
