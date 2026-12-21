import { extend, useApplication } from '@pixi/react';
import { Container, type Graphics } from 'pixi.js';
import { useLayoutEffect, useMemo } from 'react';
import { CELL_SIZE } from './constants';
import { gridTransform } from './gridTransform';
import type { GridCell, SceneProps } from '../model/types';
import { cellKey } from '../model/layoutModel';
import { SceneElement } from './elements/SceneElement';
import { GridSurface } from './GridSurface';
import { PlacementPreview } from './PlacementPreview';
import { useGridHitTest } from './useGridHitTest';
import { useViewportSize } from './useViewportSize';

extend({ Container });

function drawSelection(graphics: Graphics) {
  graphics
    .clear()
    .roundRect(1, 1, CELL_SIZE - 2, CELL_SIZE - 2, 6)
    .stroke({ color: 0x0f766e, width: 2 });
}

export function GridScene({
  columns,
  rows,
  objects,
  preview,
  hitTestRef,
  transform,
  selectedCell,
}: SceneProps & { selectedCell?: GridCell }) {
  const { app } = useApplication();
  const gridRef = useGridHitTest({ columns, rows, hitTestRef });
  const viewport = useViewportSize(app);
  const width = columns * CELL_SIZE;
  const height = rows * CELL_SIZE;
  const { scale, x, y } = gridTransform(viewport, width, height, transform);
  const hiddenKeys = preview?.hiddenKeys;
  const stationPreviews = preview?.stationPreviews;
  const placedElements = useMemo(() => {
    const elements = [];

    for (const [key, item] of objects) {
      if (
        !hiddenKeys?.includes(key) &&
        item.column < columns &&
        item.row < rows
      ) {
        elements.push(
          <SceneElement
            key={item.id}
            element={stationPreviews?.get(key) ?? item}
          />,
        );
      }
    }

    return elements;
  }, [objects, columns, rows, hiddenKeys, stationPreviews]);

  useLayoutEffect(() => {
    if (app?.renderer) {
      app.render();
    }
  }, [app, viewport, columns, rows, objects, preview, selectedCell, transform]);

  return (
    <pixiContainer ref={gridRef} scale={scale} x={x} y={y}>
      <GridSurface width={width} height={height} scale={scale} />
      {placedElements}
      {selectedCell && (
        <pixiGraphics
          x={selectedCell.column * CELL_SIZE}
          y={selectedCell.row * CELL_SIZE}
          draw={drawSelection}
        />
      )}
      {preview?.elements.map((element) => (
        <PlacementPreview
          key={cellKey(element)}
          element={element}
          blocked={preview.blocked}
        />
      ))}
    </pixiContainer>
  );
}
