import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationRunnerService } from './simulation-runner.service.js';

const simulation = {
  runId: 'run',
  warehouseId: 'warehouse',
  ownerId: 'owner',
  tickDurationMs: 500,
};

function createDeferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

describe('SimulationRunnerService', () => {
  const tick = vi.fn<(run: typeof simulation) => Promise<boolean>>();
  const warn = vi.spyOn(Logger.prototype, 'warn');
  const error = vi.spyOn(Logger.prototype, 'error');
  let runner: SimulationRunnerService;

  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    tick.mockReset().mockResolvedValue(true);
    warn.mockReset();
    error.mockReset();
    runner = new SimulationRunnerService({ tick } as never);
  });

  afterEach(async () => {
    const closing = runner.onModuleDestroy();
    await pass(2000);
    await closing;
    vi.useRealTimers();
  });

  it('ticks once per tick duration', async () => {
    runner.start(simulation);

    await pass(499);
    expect(tick).not.toHaveBeenCalled();
    await pass(1);
    expect(tick).toHaveBeenCalledExactlyOnceWith(simulation);
    await pass(1000);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it('keeps the pace when ticks take time', async () => {
    const startedAt = performance.now();
    const starts: number[] = [];
    tick.mockImplementation(async () => {
      starts.push(performance.now() - startedAt);
      await new Promise((resolve) => setTimeout(resolve, 200));

      return true;
    });
    runner.start(simulation);

    await pass(2100);

    expect(starts).toEqual([500, 1000, 1500, 2000]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs several simulations side by side', async () => {
    runner.start(simulation);
    runner.start({ ...simulation, runId: 'other', tickDurationMs: 100 });

    await pass(500);

    const runIds = tick.mock.calls.map(([{ runId }]) => runId);
    expect(runIds.filter((id) => id === 'other')).toHaveLength(5);
    expect(runIds.filter((id) => id === 'run')).toHaveLength(1);
  });

  it('ends when the run is no longer running', async () => {
    tick.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    runner.start(simulation);

    await pass(5000);

    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('can be started again after it has ended', async () => {
    tick.mockResolvedValueOnce(false);
    runner.start(simulation);
    await pass(5000);

    runner.start(simulation);
    await pass(1000);

    expect(tick).toHaveBeenCalledTimes(3);
  });

  it('does not tick twice as fast when started again while ticking', async () => {
    runner.start(simulation);
    await pass(700);
    runner.start(simulation);
    runner.start(simulation);

    await pass(1300);

    expect(tick).toHaveBeenCalledTimes(4);
  });

  it('never runs two ticks of a simulation at once', async () => {
    const pending = createDeferred<boolean>();
    tick.mockReturnValueOnce(pending.promise);
    runner.start(simulation);
    await pass(500);

    runner.start(simulation);
    await pass(5000);
    expect(tick).toHaveBeenCalledTimes(1);

    pending.resolve(true);
    await pass(0);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('keeps ticking after a resume that overtakes a tick of the paused run', async () => {
    const pending = createDeferred<boolean>();
    tick.mockReturnValueOnce(pending.promise);
    runner.start(simulation);
    await pass(500);

    runner.start(simulation);
    pending.resolve(false);
    await pass(500);

    expect(tick).toHaveBeenCalledTimes(2);
  });

  describe('when ticks are too slow', () => {
    const beSlow = (ms: number) => {
      tick.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));

        return true;
      });
    };

    it('runs them back to back and returns to the normal pace without a burst', async () => {
      const starts: number[] = [];
      tick.mockImplementation(async () => {
        starts.push(performance.now());
        const duration = starts.length <= 3 ? 800 : 0;
        await new Promise((resolve) => setTimeout(resolve, duration));

        return true;
      });
      runner.start(simulation);

      await pass(10_000);

      const gaps = starts
        .slice(1, 6)
        .map((start, index) => start - (starts[index] ?? 0));
      expect(gaps.map((gap) => Math.round(gap / 10) * 10)).toEqual([
        800, 800, 800, 500, 500,
      ]);
    });

    it('reports it once', async () => {
      beSlow(800);
      runner.start(simulation);

      await pass(5000);

      expect(warn).toHaveBeenCalledExactlyOnceWith(
        'Simulation run run cannot keep up: a tick took 800 ms of 500 ms.',
      );
    });

    it('stays silent about a tick that takes exactly its time', async () => {
      beSlow(500);
      runner.start(simulation);

      await pass(5000);

      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('when a tick fails', () => {
    it.each([
      [new TypeError('secret'), 'TypeError'],
      ['secret', 'string'],
    ])(
      'retries at the normal pace and logs %s by name',
      async (reason, name) => {
        tick.mockRejectedValueOnce(reason);
        runner.start(simulation);

        await pass(1000);

        expect(tick).toHaveBeenCalledTimes(2);
        expect(error).toHaveBeenCalledExactlyOnceWith(
          `Simulation run run failed to tick (${name}). Nothing was saved, retrying.`,
        );
      },
    );

    it('logs a lasting failure once and a new failure again', async () => {
      tick.mockRejectedValue(new Error('down'));
      runner.start(simulation);
      await pass(2500);
      expect(error).toHaveBeenCalledTimes(1);

      tick.mockResolvedValue(true);
      await pass(500);
      tick.mockRejectedValue(new Error('down'));
      await pass(1000);

      expect(error).toHaveBeenCalledTimes(2);
      expect(tick).toHaveBeenCalledTimes(8);
    });
  });

  describe('on shutdown', () => {
    it('stops ticking', async () => {
      runner.start(simulation);
      await pass(500);

      await runner.onModuleDestroy();
      await pass(5000);

      expect(tick).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('waits for the tick in progress and starts no other', async () => {
      const pending = createDeferred<boolean>();
      tick.mockReturnValueOnce(pending.promise);
      runner.start(simulation);
      await pass(500);
      let isClosed = false;

      const closing = runner.onModuleDestroy().then(() => {
        isClosed = true;
      });
      await pass(1000);
      expect(isClosed).toBe(false);

      pending.resolve(true);
      await closing;
      await pass(5000);

      expect(tick).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not start anything afterwards', async () => {
      await runner.onModuleDestroy();

      runner.start(simulation);
      await pass(5000);

      expect(tick).not.toHaveBeenCalled();
    });
  });
});
