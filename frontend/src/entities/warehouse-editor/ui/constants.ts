import type { GridSide } from '../model/types';

export const CELL_SIZE = 40;
export const MARGIN = 48;
export const CANVAS_BACKGROUND = 0xffffff;

export const WALL_OUTSET = 20;

export const ANGLE_FROM_NORTH: Record<GridSide, number> = {
  north: 0,
  east: 90,
  south: 180,
  west: 270,
};
