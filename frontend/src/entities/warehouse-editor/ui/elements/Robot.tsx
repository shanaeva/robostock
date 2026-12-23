import { ANGLE_FROM_NORTH, CELL_SIZE } from '../constants';
import type { RobotProps } from '../../model/types';
import { drawTile, sharedDrawing } from './drawing';

const drawRobot = sharedDrawing((g) => {
  drawTile(g, 0x1e293b, 0x0f172a);
  g.roundRect(12, 15, 16, 13, 3)
    .moveTo(20, 15)
    .lineTo(20, 11)
    .lineTo(17, 11)
    .moveTo(9, 20)
    .lineTo(12, 20)
    .moveTo(28, 20)
    .lineTo(31, 20)
    .stroke({ color: 0xf8fafc, width: 1.6 });
  g.circle(17, 21, 1).circle(23, 21, 1).fill(0xf8fafc);
});

const drawCargo = sharedDrawing((g) => {
  g.roundRect(16, 30, 8, 3, 1).fill(0xfbbf24);
});

export function Robot({ column, row, state, contactSide }: RobotProps) {
  const carrying = state === 'carrying';
  const defaultAngle = carrying ? 180 : 0;

  return (
    <pixiContainer
      x={(column + 0.5) * CELL_SIZE}
      y={(row + 0.5) * CELL_SIZE}
      pivot={{ x: CELL_SIZE / 2, y: CELL_SIZE / 2 }}
      angle={contactSide ? ANGLE_FROM_NORTH[contactSide] : defaultAngle}
    >
      <pixiGraphics draw={drawRobot} />
      {carrying && <pixiGraphics draw={drawCargo} />}
    </pixiContainer>
  );
}
