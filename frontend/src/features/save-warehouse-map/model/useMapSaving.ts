import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { saveWarehouseMap } from '../api/save-map';
import type { WarehouseMapChange } from './map-commands';
import { createMapSaveQueue, type MapSaveState } from './mapSaveQueue';

export const MAP_SAVE_ERROR =
  'Не удалось подтвердить сохранение. Отправка остановлена; новые правки остаются только в этой вкладке.';

// The owner is keyed by warehouseId, so switching maps starts a new session.
export function useMapSaving(warehouseId: string) {
  const queueRef = useRef<ReturnType<typeof createMapSaveQueue> | null>(null);
  const [state, setState] = useState<MapSaveState>({
    status: 'idle',
    pendingActions: 0,
  });

  useEffect(() => {
    const queue = createMapSaveQueue({
      send: (changes) => saveWarehouseMap(warehouseId, changes),
      onChange: setState,
      onError: () =>
        toast.error(MAP_SAVE_ERROR, { duration: Infinity, closeButton: true }),
    });
    queueRef.current = queue;
    function beforeUnload(event: BeforeUnloadEvent) {
      if (queue.getState().pendingActions) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', beforeUnload);

    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      queueRef.current = null;
      queue.dispose();
    };
  }, [warehouseId]);

  const enqueue = useCallback((commands: WarehouseMapChange[]) => {
    if (!queueRef.current) {
      throw new Error('Map saving is not initialized');
    }
    queueRef.current.enqueue(commands);
  }, []);

  const confirmLeave = useCallback(() => {
    return (
      !queueRef.current?.getState().pendingActions ||
      window.confirm(
        'Есть неподтверждённые изменения. При выходе они могут быть потеряны. Выйти?',
      )
    );
  }, []);

  return { state, enqueue, confirmLeave };
}
