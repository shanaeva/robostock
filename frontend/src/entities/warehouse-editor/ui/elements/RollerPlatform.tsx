import { CELL_SIZE } from '../constants';
import type { GridCell } from '../../model/types';
import { drawTile, sharedDrawing } from './drawing';

const drawReceiving = sharedDrawing((g) => {
  drawTile(g, 0xe0f2fe, 0x0284c7);
  g.moveTo(20, 11)
    .lineTo(20, 25)
    .moveTo(14, 19)
    .lineTo(20, 25)
    .lineTo(26, 19)
    .moveTo(13, 29)
    .lineTo(27, 29)
    .stroke({ color: 0x0369a1, width: 1.8 });
});

const drawShipping = sharedDrawing((g) => {
  drawTile(g, 0xede9fe, 0x7c3aed);
  g.moveTo(20, 25)
    .lineTo(20, 11)
    .moveTo(14, 17)
    .lineTo(20, 11)
    .lineTo(26, 17)
    .moveTo(13, 29)
    .lineTo(27, 29)
    .stroke({ color: 0x6d28d9, width: 1.8 });
});

export function RollerPlatform({
  column,
  row,
  kind,
}: GridCell & {
  kind: 'receiving' | 'shipping';
}) {
  return (
    <pixiGraphics
      x={column * CELL_SIZE}
      y={row * CELL_SIZE}
      draw={kind === 'receiving' ? drawReceiving : drawShipping}
    />
  );
}
