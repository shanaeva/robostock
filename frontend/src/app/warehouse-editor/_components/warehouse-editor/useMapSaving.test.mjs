// @vitest-environment jsdom
import { StrictMode, createElement } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';
import { saveWarehouseMap } from '@/entities/warehouse';
import { useMapSaving } from './useMapSaving';
import { useScenePlacement } from './useScenePlacement';

vi.mock('@/entities/warehouse', async (original) => ({
  ...(await original()),
  saveWarehouseMap: vi.fn(),
}));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));
const pointer = vi.hoisted(() => ({ current: null }));
vi.mock('./useScenePointer', () => ({
  useScenePointer: (options) => {
    pointer.current = options;

    return {
      dragTarget: null,
      hoveredKey: null,
      isMovingObject: false,
      hitTestRef: { current: null },
      finish: vi.fn(),
      pointerHandlers: {},
    };
  },
}));

const warehouseId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const objectId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const element = { id: objectId, kind: 'rack', column: 1, row: 1 };
const initialLayout = new Map();
function mount() {
  return renderHook(
    () => {
      const saving = useMapSaving(warehouseId);
      const scene = useScenePlacement(
        { columns: 10, rows: 10 },
        initialLayout,
        saving.enqueue,
      );

      return { saving, scene };
    },
    { wrapper: ({ children }) => createElement(StrictMode, null, children) },
  );
}
function drop(originKey, column, row) {
  pointer.current.onDrop(
    { element, originKey, rotateOnRelease: false },
    { column, row },
  );
}
async function advance(ms) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  saveWarehouseMap.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('editor saving integration', () => {
  it('updates immediately and saves create then move once under StrictMode', async () => {
    const { result } = mount();
    act(() => {
      drop(null, 1, 1);
      // Two events before React renders must use the latest committed layout.
      drop('1,1', 2, 1);
    });
    expect(result.current.scene.objects.has('1,1')).toBe(false);
    expect(result.current.scene.objects.get('2,1').id).toBe(objectId);
    expect(saveWarehouseMap).not.toHaveBeenCalled();
    expect(result.current.saving.state.pendingActions).toBe(2);
    await advance(300);
    expect(saveWarehouseMap.mock.calls).toEqual([
      [
        warehouseId,
        [
          {
            type: 'create',
            objectType: 'obstacle',
            objectId,
            x: 1,
            y: 1,
            quarterTurns: 0,
          },
          { type: 'move', objectType: 'obstacle', objectId, x: 2, y: 1 },
        ],
      ],
    ]);
    expect(result.current.saving.state.status).toBe('idle');
  });

  it('does not enqueue rejected placements', async () => {
    const { result } = mount();
    act(() => drop(null, -1, 1));
    await advance(300);
    expect(result.current.scene.objects.size).toBe(0);
    expect(saveWarehouseMap).not.toHaveBeenCalled();
  });

  it('keeps optimistic edits after failure and pauses further sends with one toast', async () => {
    saveWarehouseMap.mockRejectedValueOnce(new Error('network'));
    const { result } = mount();
    act(() => drop(null, 1, 1));
    await advance(300);
    expect(result.current.saving.state.status).toBe('paused');
    expect(result.current.scene.objects.has('1,1')).toBe(true);
    act(() => drop('1,1', 2, 1));
    await advance(5000);
    expect(result.current.scene.objects.has('2,1')).toBe(true);
    expect(result.current.saving.state.pendingActions).toBe(2);
    expect(saveWarehouseMap).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('warns on leaving only while changes are unacknowledged', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { result } = mount();
    expect(result.current.saving.confirmLeave()).toBe(true);
    act(() => drop(null, 1, 1));
    expect(result.current.saving.confirmLeave()).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await advance(300);
    expect(result.current.saving.confirmLeave()).toBe(true);
    const saved = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
  });

  it('cancels pending timers when leaving the editor', async () => {
    const view = mount();
    act(() => drop(null, 1, 1));
    view.unmount();
    await advance(1000);
    expect(saveWarehouseMap).not.toHaveBeenCalled();
  });
});
