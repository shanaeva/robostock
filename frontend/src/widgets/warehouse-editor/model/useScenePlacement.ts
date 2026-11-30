import { useMemo, useRef, useState } from 'react';
import {
  applyLayoutChange,
  cellKey,
  getSceneObjects,
  type PlanLayoutChange,
  type WarehouseLayout,
  type GridCell,
  type GridSize,
} from '@/entities/warehouse-editor';
import { usePlaceMapObject } from '@/features/place-map-object';
import {
  useRotateMapObject,
  ROTATE_CURSOR,
} from '@/features/rotate-map-object';
import { useDeleteMapObject } from '@/features/delete-map-object';
import {
  mapCommandsForChange,
  type WarehouseMapChange,
} from '@/features/save-warehouse-map';
import type { EditorTool, SceneDrop } from './types';
import { useScenePointer } from './useScenePointer';

export function useScenePlacement(
  grid: GridSize,
  initialLayout: WarehouseLayout,
  onCommit: (commands: WarehouseMapChange[]) => void,
) {
  const [layout, setLayout] = useState<WarehouseLayout>(() => initialLayout);
  const layoutRef = useRef(initialLayout);
  const [tool, setTool] = useState<EditorTool>('move');
  const objects = useMemo(() => getSceneObjects(layout), [layout]);
  function commit(planChange: PlanLayoutChange) {
    const previous = layoutRef.current;
    const change = planChange(previous, getSceneObjects(previous));

    if (!change) {
      return false;
    }
    const next = applyLayoutChange(previous, change);
    // Enqueue exactly once, outside React state updaters.
    onCommit(mapCommandsForChange(previous, change));
    layoutRef.current = next;
    setLayout(next);

    return true;
  }
  const rotation = useRotateMapObject(grid, commit);
  const deletion = useDeleteMapObject(layout, objects, commit);
  function drop(drag: SceneDrop, cell: GridCell) {
    if (drag.rotateOnRelease) {
      rotation.rotate(cellKey(cell));
    } else {
      placement.place(drag, cell);
    }
  }
  const pointer = useScenePointer({
    objects,
    tool,
    onGestureStart: rotation.reset,
    onDrop: drop,
    onContextMenu: deletion.open,
    onDismissMenu: deletion.close,
  });
  const placement = usePlaceMapObject(
    layout,
    objects,
    grid,
    pointer.dragTarget,
    commit,
  );
  const handlers = {
    ...pointer.pointerHandlers,
    closeContextMenu: deletion.close,
    deleteObject: deletion.remove,
    selectTool(next: EditorTool) {
      if (next !== tool) {
        pointer.finish();
        rotation.reset();
        setTool(next);
      }
    },
  };
  const hovered =
    pointer.hoveredKey !== null ? objects.get(pointer.hoveredKey) : undefined;
  const objectCursor = tool === 'rotate' ? ROTATE_CURSOR : 'grab';
  const hoverCursor = hovered ? objectCursor : undefined;
  const gridCursor = pointer.isMovingObject ? 'grabbing' : hoverCursor;

  return {
    objects,
    preview: placement.preview,
    hitTestRef: pointer.hitTestRef,
    handlers,
    gridCursor,
    rotationBlocked: rotation.blocked,
    tool,
    contextMenu: deletion.target,
    canDelete: deletion.canDelete,
  };
}
