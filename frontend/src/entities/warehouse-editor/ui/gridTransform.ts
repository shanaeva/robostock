import type { SceneProps } from '../model/types';
import { MARGIN, WALL_OUTSET } from './constants';

export function gridTransform(
  viewport: { width: number; height: number },
  width: number,
  height: number,
  transform?: SceneProps['transform'],
) {
  const padding = 2 * (WALL_OUTSET + MARGIN);
  const scale =
    transform?.scale ??
    Math.min(
      1,
      viewport.width / (width + padding),
      viewport.height / (height + padding),
    );

  return {
    scale,
    x: (viewport.width - width * scale) / 2 + (transform?.x ?? 0),
    y: (viewport.height - height * scale) / 2 + (transform?.y ?? 0),
  };
}
