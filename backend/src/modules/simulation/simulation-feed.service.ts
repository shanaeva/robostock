import { Injectable } from '@nestjs/common';
import type { StreamEvent } from './stream-messages.js';

export interface StreamUpdate {
  tick: number;
  events: readonly StreamEvent[];
  isCommand?: boolean;
}

type Listener = (update: StreamUpdate) => void;

@Injectable()
export class SimulationFeedService {
  private readonly listeners = new Map<string, Set<Listener>>();

  subscribe(runId: string, listener: Listener): () => void {
    const listeners = this.listeners.get(runId) ?? new Set();
    listeners.add(listener);
    this.listeners.set(runId, listeners);

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        this.listeners.delete(runId);
      }
    };
  }

  publish(runId: string, update: StreamUpdate): void {
    for (const listener of this.listeners.get(runId) ?? []) {
      listener(update);
    }
  }
}
