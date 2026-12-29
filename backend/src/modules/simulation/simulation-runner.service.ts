import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  SimulationTickService,
  type RunningSimulation,
} from './simulation-tick.service.js';

interface TickLoop {
  simulation: RunningSimulation;
  generation: number;
  isFailing: boolean;
  isSlow: boolean;
  timer?: NodeJS.Timeout;
  currentTick?: Promise<void>;
}

@Injectable()
export class SimulationRunnerService implements OnModuleDestroy {
  private readonly logger = new Logger(SimulationRunnerService.name);
  private readonly loops = new Map<string, TickLoop>();
  private isShuttingDown = false;

  constructor(
    @Inject(SimulationTickService)
    private readonly ticks: SimulationTickService,
  ) {}

  start(simulation: RunningSimulation): void {
    const existing = this.loops.get(simulation.runId);

    if (existing) {
      existing.generation += 1;

      return;
    }

    if (this.isShuttingDown) {
      return;
    }
    const loop = {
      simulation,
      generation: 0,
      isFailing: false,
      isSlow: false,
    };
    this.loops.set(simulation.runId, loop);
    this.schedule(loop, performance.now() + simulation.tickDurationMs);
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    const loops = [...this.loops.values()];

    for (const { timer } of loops) {
      clearTimeout(timer);
    }
    await Promise.all(
      loops.map(async ({ currentTick }) => {
        await currentTick;
      }),
    );
  }

  private schedule(loop: TickLoop, dueAt: number): void {
    loop.timer = setTimeout(
      () => {
        loop.currentTick = this.advance(loop, dueAt);
      },
      Math.max(0, dueAt - performance.now()),
    );
  }

  private async advance(loop: TickLoop, dueAt: number): Promise<void> {
    const { generation, simulation } = loop;
    const isActive = await this.tick(loop);

    if (this.isShuttingDown) {
      return;
    }

    if (!isActive && generation === loop.generation) {
      this.loops.delete(simulation.runId);

      return;
    }
    this.schedule(
      loop,
      Math.max(dueAt + simulation.tickDurationMs, performance.now()),
    );
  }

  private async tick(loop: TickLoop): Promise<boolean> {
    const { runId, tickDurationMs } = loop.simulation;
    const startedAt = performance.now();

    try {
      const isActive = await this.ticks.tick(loop.simulation);
      const elapsedMs = performance.now() - startedAt;
      loop.isFailing = false;

      if (elapsedMs > tickDurationMs && !loop.isSlow) {
        loop.isSlow = true;
        this.logger.warn(
          `Simulation run ${runId} cannot keep up: a tick took ${elapsedMs.toFixed()} ms of ${String(tickDurationMs)} ms.`,
        );
      }

      return isActive;
    } catch (error) {
      if (!loop.isFailing) {
        loop.isFailing = true;
        const reason = error instanceof Error ? error.name : typeof error;
        this.logger.error(
          `Simulation run ${runId} failed to tick (${reason}). Nothing was saved, retrying.`,
        );
      }

      return true;
    }
  }
}
