import { useCallback, useState } from 'react';
import {
  planObjectRotation,
  type CommitLayoutChange,
  type GridSize,
} from '@/entities/warehouse-editor';

export function useRotateMapObject(grid: GridSize, commit: CommitLayoutChange) {
  const [blocked, setBlocked] = useState(false);
  const reset = useCallback(() => setBlocked(false), []);
  function rotate(key: string) {
    const applied = commit((layout, objects) =>
      planObjectRotation(layout, objects, grid, key),
    );

    if (!applied) {
      setBlocked(true);
    }

    return applied;
  }

  return { rotate, blocked, reset };
}
