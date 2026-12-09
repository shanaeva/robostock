import { ANGLE_FROM_NORTH, CELL_SIZE } from '../constants';
import type { ChargingStationProps } from '../../model/types';
import { drawTile, sharedDrawing } from './drawing';

const drawChargingStation = sharedDrawing((g) => {
  drawTile(g, 0xdcfce7, 0x16a34a);
  g.poly([22, 10, 12, 22, 19, 22, 17, 30, 28, 17, 21, 17]).stroke({
    color: 0x166534,
    width: 1.6,
  });
});

const drawChargingContacts = sharedDrawing((g) => {
  g.roundRect(15, 32, 10, 3, 1.5).fill(0x166534);
});

export function ChargingStation({
  column,
  row,
  contactSides,
  facing = 'south',
}: ChargingStationProps) {
  const sides = contactSides?.length ? contactSides : [facing];

  return (
    <pixiContainer x={column * CELL_SIZE} y={row * CELL_SIZE}>
      <pixiGraphics
        x={CELL_SIZE / 2}
        y={CELL_SIZE / 2}
        pivot={{ x: CELL_SIZE / 2, y: CELL_SIZE / 2 }}
        angle={ANGLE_FROM_NORTH[facing] - ANGLE_FROM_NORTH.south}
        draw={drawChargingStation}
      />
      {sides.map((side) => (
        <pixiGraphics
          key={side}
          x={CELL_SIZE / 2}
          y={CELL_SIZE / 2}
          pivot={{ x: CELL_SIZE / 2, y: CELL_SIZE / 2 }}
          angle={ANGLE_FROM_NORTH[side] - ANGLE_FROM_NORTH.south}
          draw={drawChargingContacts}
        />
      ))}
    </pixiContainer>
  );
}
