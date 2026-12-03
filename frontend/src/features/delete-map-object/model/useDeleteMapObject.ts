import { useCallback, useState } from 'react';
import {
  planObjectRemoval,
  type CommitLayoutChange,
  type SceneObjects,
  type WarehouseLayout,
} from '@/entities/warehouse-editor';

export type DeleteTarget = { key: string; x: number; y: number };

export function useDeleteMapObject(
  layout: WarehouseLayout,
  objects: SceneObjects,
  commit: CommitLayoutChange,
) {
  const [target, setTarget] = useState<DeleteTarget | null>(null);
  const close = useCallback(() => setTarget(null), []);
  const canDelete =
    target !== null && planObjectRemoval(layout, objects, target.key) !== null;
  function remove() {
    if (!target || !canDelete) {
      return;
    }
    commit((current, occupied) =>
      planObjectRemoval(current, occupied, target.key),
    );
    close();
  }

  return {
    target: target && objects.has(target.key) ? target : null,
    open: setTarget,
    close,
    canDelete,
    remove,
  };
}
