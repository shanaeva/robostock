import { CELL_SIZE } from '../constants';
import type { GridCell } from '../../model/types';
import { sharedDrawing, drawTile } from './drawing';

const drawRack = sharedDrawing((g) => {
  drawTile(g, 0xfef3c7, 0xd97706);
  g.roundRect(12, 12, 16, 16, 2).stroke({ color: 0x92400e, width: 1.6 });
  g.moveTo(12, 18)
    .lineTo(28, 18)
    .moveTo(12, 23)
    .lineTo(28, 23)
    .stroke({ color: 0x92400e, width: 1.6 });
});

export function Rack({ column, row }: GridCell) {
  return (
    <pixiGraphics x={column * CELL_SIZE} y={row * CELL_SIZE} draw={drawRack} />
  );
}
