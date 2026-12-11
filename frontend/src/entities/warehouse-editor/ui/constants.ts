import type { GridSide } from '../model/types';

export const CELL_SIZE = 40;
export const MARGIN = 8;
export const CANVAS_BACKGROUND = 0xf5f5f5;

export const WALL_OUTSET = 10;

export const ANGLE_FROM_NORTH: Record<GridSide, number> = {
  north: 0,
  east: 90,
  south: 180,
  west: 270,
};
