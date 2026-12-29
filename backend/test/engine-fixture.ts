import type { RobotWaitReason } from '../src/generated/prisma/enums.js';
import {
  Grid,
  isSameCell,
  type Cell,
} from '../src/modules/simulation/engine/grid.js';
import {
  hasReachedRefuge,
  runDeliveryTick,
  type PhaseChange,
  type TickResult,
} from '../src/modules/simulation/engine/deliveries.js';
import {
  isResting,
  isReturning,
  type DeliveryTask,
  type EngineRobot,
  type RobotCondition,
  type Traveller,
} from '../src/modules/simulation/engine/robot-state.js';
import type { RobotOutcome } from '../src/modules/simulation/engine/simulation-engine.js';

export interface RobotOptions {
  condition?: RobotCondition;
  phase?: EngineRobot['phase'];
  target?: Cell | null;
  nextStep?: Cell | null;
  refuge?: Cell | null;
  task?: DeliveryTask | null;
  assignedTick?: number | null;
  updatedTick?: number;
}

export interface ParkingOptions {
  stations?: readonly Cell[];
  parkingDelayTicks?: number;
}

export const ACTIVE: RobotCondition = {
  mode: 'ACTIVE',
  waitReason: null,
  waitingSinceTick: null,
};

export const FAULTY: RobotCondition = {
  mode: 'FAULTY',
  waitReason: null,
  waitingSinceTick: null,
};

export const waiting = (
  waitingSinceTick: number,
  waitReason: RobotWaitReason = 'CELL_OCCUPIED',
): RobotCondition => ({ mode: 'WAITING', waitReason, waitingSinceTick });

export const at = (x: number, y: number): Cell => ({ x, y });

export const makeRobot = (
  id: string,
  position: Cell,
  { condition = ACTIVE, ...details }: RobotOptions = {},
): EngineRobot => ({
  ...condition,
  id,
  name: id,
  position,
  target: null,
  nextStep: null,
  refuge: null,
  phase: 'IDLE',
  task: null,
  assignedTick: null,
  updatedTick: 0,
  ...details,
});

export const makeTraveller = (
  id: string,
  position: Cell,
  target: Cell,
  options: Omit<RobotOptions, 'target'> = {},
): Traveller => ({
  ...makeRobot(id, position, { phase: 'TO_PICKUP', ...options }),
  target,
});

export function parseMap(...rows: readonly string[]) {
  const blocked: Cell[] = [];
  const marks = new Map<string, Cell>();

  rows.forEach((row, y) => {
    row.split('').forEach((symbol, x) => {
      if (symbol === '#') {
        blocked.push({ x, y });
      } else if (symbol !== '.') {
        marks.set(symbol, { x, y });
      }
    });
  });

  return {
    grid: new Grid(rows[0]?.length ?? 0, rows.length, blocked),
    find: (symbol: string): Cell => {
      const cell = marks.get(symbol);

      if (!cell) {
        throw new Error(`The map has no "${symbol}".`);
      }

      return cell;
    },
  };
}

export function createRandom(seed: number): (limit: number) => number {
  let state = seed;

  return (limit) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * limit);
  };
}

const getCondition = (source: RobotCondition): RobotCondition =>
  source.mode === 'WAITING'
    ? waiting(source.waitingSinceTick, source.waitReason)
    : { mode: source.mode, waitReason: null, waitingSinceTick: null };

export class EngineSimulation {
  tick = 0;
  private readonly robots = new Map<string, EngineRobot>();
  private readonly paths = new Map<string, readonly Cell[]>();
  private readonly queue: DeliveryTask[] = [];

  constructor(
    private readonly grid: Grid,
    robots: readonly EngineRobot[],
    private readonly parking: ParkingOptions = {},
  ) {
    for (const robot of robots) {
      this.robots.set(robot.id, robot);
    }
  }

  get state(): readonly EngineRobot[] {
    return [...this.robots.values()];
  }

  get(id: string): EngineRobot {
    const robot = this.robots.get(id);

    if (!robot) {
      throw new Error(`There is no robot "${id}".`);
    }

    return robot;
  }

  sendTo(id: string, target: Cell): void {
    const robot = this.get(id);
    this.paths.delete(id);
    this.robots.set(id, {
      ...robot,
      target,
      nextStep: null,
      refuge: null,
      assignedTick: this.tick,
    });
  }

  setCondition(id: string, condition: RobotCondition): void {
    const robot = this.get(id);
    this.robots.set(id, { ...robot, ...condition, updatedTick: this.tick });
  }

  get reservedCells(): readonly Cell[] {
    const carried = new Set(['TO_DROPOFF', 'UNLOADING']);

    return [
      ...this.queue.flatMap(({ pickup, dropoff }) => [pickup, dropoff]),
      ...this.state.flatMap(({ task, phase }) =>
        !task
          ? []
          : carried.has(phase)
            ? [task.dropoff]
            : [task.pickup, task.dropoff],
      ),
    ];
  }

  addTask(task: DeliveryTask): void {
    this.queue.push(task);
  }

  advance(): RobotOutcome[] {
    return this.advanceDeliveries().outcomes;
  }

  advanceDeliveries(): TickResult {
    this.tick += 1;
    const result = runDeliveryTick({
      tick: this.tick,
      grid: this.grid,
      robots: this.state,
      queuedTasks: this.queue,
      reservedCells: this.reservedCells,
      ...this.parking,
    });

    for (const { robot, task } of result.assignments) {
      this.queue.splice(this.queue.indexOf(task), 1);
      this.paths.delete(robot.id);
      this.robots.set(robot.id, {
        ...robot,
        ...ACTIVE,
        phase: 'TO_PICKUP',
        target: task.pickup,
        nextStep: null,
        refuge: null,
        task,
        assignedTick: this.tick,
        updatedTick: this.tick,
      });
    }

    for (const { id } of result.abandonedTrips) {
      this.paths.delete(id);
    }

    for (const outcome of result.outcomes) {
      this.apply(outcome);
    }

    for (const change of result.phaseChanges) {
      this.applyPhase(change);
    }

    return result;
  }

  advanceUntilArrival(limit: number): void {
    const isFinished = () =>
      this.state.every(
        ({ position, target }) => !target || isSameCell(position, target),
      );

    while (!isFinished() && this.tick < limit) {
      this.advance();
    }
  }

  private apply(outcome: RobotOutcome): void {
    const { robot, position, newPath } = outcome;
    const path = newPath ?? this.paths.get(robot.id) ?? [];
    const remaining = isSameCell(robot.position, position)
      ? path
      : path.slice(1);
    const isChanged =
      !isSameCell(robot.position, position) ||
      outcome.mode !== robot.mode ||
      outcome.waitReason !== robot.waitReason;
    const isRefugeLeft =
      (isResting(robot) && hasReachedRefuge(outcome)) ||
      (robot.target !== null && isSameCell(position, robot.target));
    this.paths.set(robot.id, remaining);
    this.robots.set(robot.id, {
      ...robot,
      ...getCondition(outcome),
      position,
      nextStep: remaining[0] ?? null,
      refuge: isRefugeLeft ? null : robot.refuge,
      updatedTick: isChanged ? this.tick : this.get(robot.id).updatedTick,
    });
  }

  private applyPhase({ robot: old, phase, target }: PhaseChange): void {
    const { id } = old;
    const robot = this.get(id);
    const isDone = phase === 'IDLE';

    if (isReturning({ phase }) || old.phase === 'PARKED') {
      this.robots.set(id, {
        ...robot,
        phase,
        target,
        updatedTick: this.tick,
      });

      return;
    }
    this.paths.delete(id);
    this.robots.set(id, {
      ...robot,
      ...(isResting({ phase }) ? ACTIVE : {}),
      phase,
      target,
      updatedTick: this.tick,
      nextStep: null,
      refuge: null,
      task: isDone ? null : robot.task,
      assignedTick: isDone ? null : robot.assignedTick,
    });
  }
}
