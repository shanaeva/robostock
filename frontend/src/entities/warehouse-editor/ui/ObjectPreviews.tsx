import { extend, useApplication } from '@pixi/react';
import { Container } from 'pixi.js';
import { useLayoutEffect } from 'react';
import { CELL_SIZE } from './constants';
import { SceneElement } from './elements/SceneElement';
import { createSceneElement } from '../model/utils';
import type { ElementKind } from '../model/types';
import { PixiCanvas } from './PixiCanvas';

extend({ Container });

type ObjectPreviewsProps = {
  elements: readonly { id: ElementKind }[];
  width: number;
  rowHeight: number;
};

function IconList({ elements, rowHeight }: Omit<ObjectPreviewsProps, 'width'>) {
  const { app } = useApplication();
  useLayoutEffect(() => {
    if (app?.renderer) {
      app.render();
    }
  }, [app]);

  return elements.map(({ id }, index) => (
    <pixiContainer key={id} y={index * rowHeight + (rowHeight - CELL_SIZE) / 2}>
      <SceneElement element={createSceneElement(id, { column: 0, row: 0 })} />
    </pixiContainer>
  ));
}

export function ObjectPreviews({
  elements,
  width,
  rowHeight,
}: ObjectPreviewsProps) {
  return (
    <PixiCanvas
      width={width}
      height={elements.length * rowHeight}
      backgroundAlpha={0}
      antialias
    >
      <IconList elements={elements} rowHeight={rowHeight} />
    </PixiCanvas>
  );
}
