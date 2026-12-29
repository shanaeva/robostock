import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamUpdate } from './simulation-feed.service.js';
import { StreamConnection } from './stream-connection.js';
import type { SnapshotMessage, StreamEvent } from './stream-messages.js';

const snapshotAt = (tick: number): SnapshotMessage => ({
  event: 'simulation.snapshot',
  runId: 'run',
  tick,
  tickDurationMs: 500,
  robots: [],
});

const updateAt = (tick: number, robotIds = ['a']): StreamUpdate => ({
  tick,
  events: robotIds.map((robotId) => ({
    event: 'robot.moved' as const,
    runId: 'run',
    robotId,
    tick,
    from: { x: 0, y: 0 },
    to: { x: 1, y: 0 },
  })),
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('StreamConnection', () => {
  const loadSnapshot = vi.fn<() => Promise<SnapshotMessage>>();
  const fail = vi.fn();
  let sent: (SnapshotMessage | StreamEvent)[];
  let connection: StreamConnection;

  const names = () => sent.map(({ event, tick }) => `${event} ${String(tick)}`);
  const holdSnapshot = () => {
    let release: (tick: number) => void = () => undefined;
    loadSnapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        release = (tick) => {
          resolve(snapshotAt(tick));
        };
      }),
    );

    return (tick: number) => {
      release(tick);
    };
  };

  beforeEach(() => {
    sent = [];
    fail.mockReset();
    loadSnapshot.mockReset();
    connection = new StreamConnection({
      loadSnapshot,
      send: (message) => sent.push(message),
      fail,
    });
  });

  it('sends the snapshot first', async () => {
    loadSnapshot.mockResolvedValue(snapshotAt(4));

    await connection.synchronize();

    expect(sent).toEqual([snapshotAt(4)]);
    expect(fail).not.toHaveBeenCalled();
  });

  it('sends the events of the next ticks in order', async () => {
    loadSnapshot.mockResolvedValue(snapshotAt(4));
    await connection.synchronize();

    connection.receive(updateAt(5, ['a', 'b']));
    connection.receive(updateAt(6, []));
    connection.receive(updateAt(7, ['b']));

    expect(sent.slice(1)).toEqual([
      ...updateAt(5, ['a', 'b']).events,
      ...updateAt(7, ['b']).events,
    ]);
    expect(loadSnapshot).toHaveBeenCalledOnce();
  });

  it.each([3, 4])(
    'drops tick %i, which the snapshot includes',
    async (tick) => {
      loadSnapshot.mockResolvedValue(snapshotAt(4));
      await connection.synchronize();

      connection.receive(updateAt(tick));

      expect(names()).toEqual(['simulation.snapshot 4']);
    },
  );

  it('drops a repeated tick', async () => {
    loadSnapshot.mockResolvedValue(snapshotAt(0));
    await connection.synchronize();

    connection.receive(updateAt(1));
    connection.receive(updateAt(1));

    expect(names()).toEqual(['simulation.snapshot 0', 'robot.moved 1']);
  });

  it('keeps what happens while the snapshot is read', async () => {
    const release = holdSnapshot();
    const synchronized = connection.synchronize();

    for (const tick of [3, 4, 5, 6]) {
      connection.receive(updateAt(tick));
    }
    expect(sent).toEqual([]);
    release(4);
    await synchronized;

    expect(names()).toEqual([
      'simulation.snapshot 4',
      'robot.moved 5',
      'robot.moved 6',
    ]);
    connection.receive(updateAt(7));
    expect(names().at(-1)).toBe('robot.moved 7');
  });

  it('starts over after a gap', async () => {
    loadSnapshot.mockResolvedValueOnce(snapshotAt(1));
    await connection.synchronize();
    const release = holdSnapshot();

    connection.receive(updateAt(3));
    connection.receive(updateAt(4));
    connection.receive(updateAt(5));
    expect(loadSnapshot).toHaveBeenCalledTimes(2);
    release(4);
    await settle();

    expect(names()).toEqual([
      'simulation.snapshot 1',
      'simulation.snapshot 4',
      'robot.moved 5',
    ]);
  });

  it('starts over when the gap is among the kept ticks', async () => {
    const release = holdSnapshot();
    loadSnapshot.mockResolvedValueOnce(snapshotAt(8));
    const synchronized = connection.synchronize();

    connection.receive(updateAt(3));
    connection.receive(updateAt(8));
    connection.receive(updateAt(9));
    release(2);
    await synchronized;
    await settle();

    expect(names()).toEqual([
      'simulation.snapshot 2',
      'robot.moved 3',
      'simulation.snapshot 8',
      'robot.moved 9',
    ]);
  });

  describe('with commands between ticks', () => {
    const commandAt = (tick: number): StreamUpdate => ({
      ...updateAt(tick, ['command']),
      isCommand: true,
    });

    it('sends a command of the current tick and goes on', async () => {
      loadSnapshot.mockResolvedValue(snapshotAt(4));
      await connection.synchronize();

      connection.receive(commandAt(4));
      connection.receive(commandAt(4));
      connection.receive(updateAt(5));
      connection.receive(commandAt(5));

      expect(names().slice(1)).toEqual([
        'robot.moved 4',
        'robot.moved 4',
        'robot.moved 5',
        'robot.moved 5',
      ]);
      expect(loadSnapshot).toHaveBeenCalledOnce();
    });

    it.each([3, 5])(
      'starts over after a command of tick %i instead of 4',
      async (tick) => {
        loadSnapshot.mockResolvedValueOnce(snapshotAt(4));
        loadSnapshot.mockResolvedValueOnce(snapshotAt(5));
        await connection.synchronize();

        connection.receive(commandAt(tick));
        await settle();

        expect(names()).toEqual([
          'simulation.snapshot 4',
          'simulation.snapshot 5',
        ]);
      },
    );

    it('keeps commands that the snapshot may not include', async () => {
      const release = holdSnapshot();
      const synchronized = connection.synchronize();
      connection.receive(commandAt(3));
      connection.receive(updateAt(4));
      connection.receive(commandAt(4));
      connection.receive(updateAt(5));
      release(4);
      await synchronized;

      expect(names()).toEqual([
        'simulation.snapshot 4',
        'robot.moved 4',
        'robot.moved 5',
      ]);
      expect(loadSnapshot).toHaveBeenCalledOnce();
    });

    it('sends a kept command only once', async () => {
      const release = holdSnapshot();
      loadSnapshot.mockResolvedValueOnce(snapshotAt(4));
      const synchronized = connection.synchronize();
      connection.receive(commandAt(4));
      release(4);
      await synchronized;

      connection.receive(commandAt(3));
      await settle();

      expect(names()).toEqual([
        'simulation.snapshot 4',
        'robot.moved 4',
        'simulation.snapshot 4',
      ]);
    });
  });

  it('fails without a snapshot and sends nothing', async () => {
    loadSnapshot.mockRejectedValue(new Error('database'));

    await connection.synchronize();
    connection.receive(updateAt(1));

    expect(fail).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
  });

  it('fails when the snapshot cannot be sent', async () => {
    loadSnapshot.mockResolvedValue(snapshotAt(0));
    const broken = new StreamConnection({
      loadSnapshot,
      send: () => {
        throw new Error('socket');
      },
      fail,
    });

    await broken.synchronize();

    expect(fail).toHaveBeenCalledOnce();
  });
});
