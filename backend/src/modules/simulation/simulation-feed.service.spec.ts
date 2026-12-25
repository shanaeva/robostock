import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationFeedService } from './simulation-feed.service.js';

const update = { tick: 1, events: [] };

describe('SimulationFeedService', () => {
  let feed: SimulationFeedService;

  beforeEach(() => {
    feed = new SimulationFeedService();
  });

  it('tells every listener of the run', () => {
    const listeners = [vi.fn(), vi.fn()];
    const stranger = vi.fn();
    listeners.forEach((listener) => feed.subscribe('run', listener));
    feed.subscribe('other', stranger);

    feed.publish('run', update);

    for (const listener of listeners) {
      expect(listener).toHaveBeenCalledExactlyOnceWith(update);
    }
    expect(stranger).not.toHaveBeenCalled();
  });

  it('accepts updates nobody listens to', () => {
    expect(() => {
      feed.publish('run', update);
    }).not.toThrow();
  });

  it('forgets a listener that leaves and keeps the others', () => {
    const [leaving, staying] = [vi.fn(), vi.fn()];
    const leave = feed.subscribe('run', leaving);
    feed.subscribe('run', staying);

    leave();
    feed.publish('run', update);

    expect(leaving).not.toHaveBeenCalled();
    expect(staying).toHaveBeenCalledOnce();
  });

  it('accepts new listeners after the last one has left', () => {
    feed.subscribe('run', vi.fn())();
    const listener = vi.fn();
    feed.subscribe('run', listener);

    feed.publish('run', update);

    expect(listener).toHaveBeenCalledOnce();
  });
});
