import type { StreamUpdate } from './simulation-feed.service.js';
import type { SnapshotMessage, StreamEvent } from './stream-messages.js';

interface StreamConnectionOptions {
  loadSnapshot: () => Promise<SnapshotMessage>;
  send: (message: SnapshotMessage | StreamEvent) => void;
  fail: () => void;
}

export class StreamConnection {
  private lastTick: number | null = null;
  private pending: StreamUpdate[] = [];

  constructor(private readonly options: StreamConnectionOptions) {}

  async synchronize(): Promise<void> {
    this.lastTick = null;

    let snapshotTick: number;

    try {
      const snapshot = await this.options.loadSnapshot();
      this.options.send(snapshot);
      snapshotTick = snapshot.tick;
    } catch {
      this.options.fail();

      return;
    }
    const updates = this.pending.filter(({ tick }) => tick >= snapshotTick);
    this.pending = [];
    this.lastTick = snapshotTick;

    for (const update of updates) {
      this.receive(update);
    }
  }

  receive(update: StreamUpdate): void {
    const { tick, events, isCommand = false } = update;

    if (this.lastTick === null) {
      this.pending.push(update);

      return;
    }
    const expectedTick = isCommand ? this.lastTick : this.lastTick + 1;

    if (tick < expectedTick && !isCommand) {
      return;
    }

    if (tick !== expectedTick) {
      void this.synchronize();

      return;
    }
    this.lastTick = tick;

    for (const event of events) {
      this.options.send(event);
    }
  }
}
