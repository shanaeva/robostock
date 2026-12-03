// @vitest-environment jsdom
import { StrictMode, createElement } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';
import { apiFetch } from '@/shared/api';
import { useMapSaving } from '@/features/save-warehouse-map';
import { useScenePlacement } from './useScenePlacement';

vi.mock('@/shared/api', async (original) => ({
  ...(await original()),
  apiFetch: vi.fn(),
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
function mount(layout = initialLayout) {
  return renderHook(
    () => {
      const saving = useMapSaving(warehouseId);
      const scene = useScenePlacement(
        { columns: 10, rows: 10 },
        layout,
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
  apiFetch.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('editor saving integration', () => {
  it('composes placement, rotation and deletion into one ordered batch', async () => {
    const { result } = mount();
    act(() => drop(null, 1, 1));
    act(() =>
      pointer.current.onDrop(
        { element, originKey: '1,1', rotateOnRelease: true },
        { column: 1, row: 1 },
      ),
    );
    expect(result.current.scene.objects.get('1,1').quarterTurns).toBe(1);
    act(() => pointer.current.onContextMenu({ key: '1,1', x: 10, y: 10 }));
    expect(result.current.scene.canDelete).toBe(true);
    act(() => result.current.scene.handlers.deleteObject());
    expect(result.current.scene.objects.size).toBe(0);
    expect(result.current.scene.contextMenu).toBeNull();
    await advance(300);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const { changes } = JSON.parse(apiFetch.mock.calls[0][1].body);
    expect(changes.map((change) => change.type)).toEqual([
      'create',
      'rotate',
      'delete',
    ]);
    expect(changes.every((change) => change.objectId === objectId)).toBe(true);
  });

  it('keeps blocked rotation and deletion local without saving rejected actions', async () => {
    const layout = new Map([
      [
        '1,1',
        {
          id: objectId,
          kind: 'charger',
          column: 1,
          row: 1,
          facing: 'north',
          robots: { north: { id: 'robot', name: 'R', state: 'idle' } },
        },
      ],
      ['2,1', { id: 'rack', kind: 'rack', column: 2, row: 1 }],
    ]);
    const { result } = mount(layout);
    act(() =>
      pointer.current.onDrop(
        {
          element: result.current.scene.objects.get('1,1'),
          originKey: '1,1',
          rotateOnRelease: true,
        },
        { column: 1, row: 1 },
      ),
    );
    expect(result.current.scene.rotationBlocked).toBe(true);
    act(() => pointer.current.onContextMenu({ key: '1,1', x: 10, y: 10 }));
    expect(result.current.scene.canDelete).toBe(false);
    act(() => result.current.scene.handlers.deleteObject());
    expect(result.current.scene.objects.size).toBe(3);
    act(() => pointer.current.onGestureStart());
    expect(result.current.scene.rotationBlocked).toBe(false);
    await advance(300);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('updates immediately and saves create then move once under StrictMode', async () => {
    const { result } = mount();
    act(() => {
      drop(null, 1, 1);
      // Two events before React renders must use the latest committed layout.
      drop('1,1', 2, 1);
    });
    expect(result.current.scene.objects.has('1,1')).toBe(false);
    expect(result.current.scene.objects.get('2,1').id).toBe(objectId);
    expect(apiFetch).not.toHaveBeenCalled();
    expect(result.current.saving.state.pendingActions).toBe(2);
    await advance(300);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const [url, options] = apiFetch.mock.calls[0];
    expect(url).toBe(`/warehouses/${warehouseId}/objects`);
    expect(options.method).toBe('PATCH');
    expect(JSON.parse(options.body)).toEqual({
      changes: [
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
    });
    expect(result.current.saving.state.status).toBe('idle');
  });

  it('does not enqueue rejected placements', async () => {
    const { result } = mount();
    act(() => drop(null, -1, 1));
    await advance(300);
    expect(result.current.scene.objects.size).toBe(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('keeps optimistic edits after failure and pauses further sends with one toast', async () => {
    apiFetch.mockRejectedValueOnce(new Error('network'));
    const { result } = mount();
    act(() => drop(null, 1, 1));
    await advance(300);
    expect(result.current.saving.state.status).toBe('paused');
    expect(result.current.scene.objects.has('1,1')).toBe(true);
    act(() => drop('1,1', 2, 1));
    await advance(5000);
    expect(result.current.scene.objects.has('2,1')).toBe(true);
    expect(result.current.saving.state.pendingActions).toBe(2);
    expect(apiFetch).toHaveBeenCalledTimes(1);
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
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
