import { useMemo } from 'react';
import {
  planPlacement,
  type CommitLayoutChange,
  type GridCell,
  type GridSize,
  type PlacementDrag,
  type SceneObjects,
  type ScenePreview,
  type WarehouseLayout,
} from '@/entities/warehouse-editor';

type PlacementTarget = { drag: PlacementDrag; cell: GridCell };

export function usePlaceMapObject(
  layout: WarehouseLayout,
  objects: SceneObjects,
  { columns, rows }: GridSize,
  target: PlacementTarget | null,
  commit: CommitLayoutChange,
) {
  const preview = useMemo<ScenePreview | null>(() => {
    if (!target) {
      return null;
    }
    const { drag, cell } = target;
    const plan = planPlacement(layout, objects, { columns, rows }, drag, cell);

    if (plan) {
      return {
        elements: plan.elements,
        hiddenKeys: plan.hiddenKeys,
        blocked: false,
        stationPreviews: plan.stationPreviews,
      };
    }

    return {
      elements: [{ ...drag.element, column: cell.column, row: cell.row }],
      hiddenKeys: [],
      blocked: true,
    };
  }, [layout, objects, columns, rows, target]);

  function place(drag: PlacementDrag, cell: GridCell) {
    return commit((current, occupied) =>
      planPlacement(current, occupied, { columns, rows }, drag, cell),
    );
  }

  return { place, preview };
}
