import { extend } from '@pixi/react';
import { Graphics, GraphicsContext } from 'pixi.js';

extend({ Graphics });

export function drawTile(
  graphics: GraphicsContext,
  fill: number,
  border: number,
) {
  graphics
    .roundRect(3, 3, 34, 34, 6)
    .fill(fill)
    .stroke({ color: border, width: 1 });
}

// All instances of the same part reuse its drawing instructions and geometry.
export function sharedDrawing(build: (context: GraphicsContext) => void) {
  let context: GraphicsContext | undefined;

  return (graphics: Graphics) => {
    if (!context) {
      context = new GraphicsContext();
      build(context);
    }
    graphics.context = context;
  };
}
