import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WarehouseMapChange } from './map-commands';
import { createMapSaveQueue } from './mapSaveQueue';

const move = (n: number): WarehouseMapChange => ({
  type: 'move',
  objectType: 'obstacle',
  objectId: String(n),
  x: n,
  y: 0,
});
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });

  return { promise, resolve, reject };
}
function setup(
  send = vi
    .fn<(changes: WarehouseMapChange[]) => Promise<void>>()
    .mockResolvedValue(undefined),
) {
  const onError = vi.fn();
  const queue = createMapSaveQueue({ send, onError });

  return { queue, send, onError };
}

describe('map save queue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('collects actions for 300 ms without postponing on each edit', async () => {
    const { queue, send } = setup();
    queue.enqueue([move(1)]);
    await vi.advanceTimersByTimeAsync(200);
    queue.enqueue([move(2), move(3)]);
    await vi.advanceTimersByTimeAsync(99);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send.mock.calls).toEqual([[[move(1), move(2), move(3)]]]);
    expect(queue.getState()).toEqual({ status: 'idle', pendingActions: 0 });
  });

  it('allows editing during a request but sends requests sequentially', async () => {
    const first = deferred();
    const { queue, send } = setup(
      vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined),
    );
    queue.enqueue([move(1)]);
    await vi.advanceTimersByTimeAsync(300);
    queue.enqueue([move(2)]);
    await vi.advanceTimersByTimeAsync(500);
    expect(send).toHaveBeenCalledTimes(1);
    expect(queue.getState()).toEqual({ status: 'saving', pendingActions: 2 });
    first.resolve();
    await vi.advanceTimersByTimeAsync(1);
    expect(send.mock.calls).toEqual([[[move(1)]], [[move(2)]]]);
    expect(queue.getState().status).toBe('idle');
  });

  it('keeps the collection window for fresh actions after a quick response', async () => {
    const first = deferred();
    const { queue, send } = setup(
      vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined),
    );
    queue.enqueue([move(1)]);
    await vi.advanceTimersByTimeAsync(300);
    queue.enqueue([move(2)]);
    first.resolve();
    await vi.advanceTimersByTimeAsync(299);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('splits at 400 operations without splitting one action or its moveGroup', async () => {
    const { queue, send } = setup();
    const prefix = Array.from({ length: 398 }, (_, n) => move(n));
    const action: WarehouseMapChange[] = [
      {
        type: 'moveGroup',
        moves: [
          { objectType: 'station', objectId: 's', x: 1, y: 1 },
          { objectType: 'robot', objectId: 'r', x: 1, y: 2 },
        ],
      },
      {
        type: 'rotate',
        objectType: 'station',
        objectId: 's',
        direction: 'south',
      },
    ];
    prefix.forEach((command) => queue.enqueue([command]));
    queue.enqueue(action);
    await vi.advanceTimersByTimeAsync(301);
    expect(send.mock.calls).toEqual([[prefix], [action]]);
  });

  it('accepts exactly 400 operations and rejects oversized actions before enqueue', async () => {
    const { queue, send } = setup();
    expect(() =>
      queue.enqueue(Array.from({ length: 401 }, (_, n) => move(n))),
    ).toThrow('400');
    expect(queue.getState().pendingActions).toBe(0);
    const commands = Array.from({ length: 400 }, (_, n) => move(n));
    queue.enqueue(commands);
    await vi.advanceTimersByTimeAsync(300);
    expect(send).toHaveBeenCalledWith(commands);
  });

  it('retains failed and later actions, reports once, and never retries automatically', async () => {
    const request = deferred();
    const { queue, send, onError } = setup(
      vi.fn().mockReturnValue(request.promise),
    );
    queue.enqueue([move(1)]);
    await vi.advanceTimersByTimeAsync(300);
    queue.enqueue([move(2)]);
    const error = new Error('Connection lost after server commit');
    request.reject(error);
    await vi.advanceTimersByTimeAsync(0);
    queue.enqueue([move(3)]);
    await vi.advanceTimersByTimeAsync(10000);
    expect(queue.getState()).toEqual({ status: 'paused', pendingActions: 3 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls).toEqual([[error]]);
  });

  it('handles synchronous transport errors too', async () => {
    const error = new Error('Transport unavailable');
    const { queue, onError } = setup(
      vi.fn(() => {
        throw error;
      }),
    );
    queue.enqueue([move(1)]);
    await vi.advanceTimersByTimeAsync(300);
    expect(queue.getState().status).toBe('paused');
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('snapshots nested commands and ignores empty actions', async () => {
    const { queue, send } = setup();
    queue.enqueue([]);
    expect(vi.getTimerCount()).toBe(0);
    const commands: WarehouseMapChange[] = [
      {
        type: 'moveGroup',
        moves: [{ objectType: 'robot', objectId: 'r', x: 1, y: 2 }],
      },
    ];
    const expected = structuredClone(commands);
    queue.enqueue(commands);

    if (commands[0].type === 'moveGroup') {
      commands[0].moves[0].x = 99;
    }
    commands.push(move(9));
    await vi.advanceTimersByTimeAsync(300);
    expect(send).toHaveBeenCalledWith(expected);
  });

  it('cancels scheduled sends on disposal', async () => {
    const { queue, send } = setup();
    queue.enqueue([move(1)]);
    queue.dispose();
    queue.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).not.toHaveBeenCalled();
    expect(queue.getState()).toEqual({ status: 'disposed', pendingActions: 0 });
    expect(() => queue.enqueue([move(2)])).toThrow('disposed');
  });

  it.each(['resolve', 'reject'] as const)(
    'ignores late %s after disposal',
    async (outcome) => {
      const request = deferred();
      const { queue, send, onError } = setup(
        vi.fn().mockReturnValue(request.promise),
      );
      queue.enqueue([move(1)]);
      await vi.advanceTimersByTimeAsync(300);
      queue.enqueue([move(2)]);
      queue.dispose();

      if (outcome === 'resolve') {
        request.resolve();
      } else {
        request.reject(new Error('late error'));
      }
      await vi.advanceTimersByTimeAsync(1000);
      expect(send).toHaveBeenCalledTimes(1);
      expect(onError).not.toHaveBeenCalled();
      expect(queue.getState().status).toBe('disposed');
    },
  );
});
