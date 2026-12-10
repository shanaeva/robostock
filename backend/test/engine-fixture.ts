import type { RobotWaitReason } from '../src/generated/prisma/enums.js';
import {
  Grid,
  isSameCell,
  type Cell,
} from '../src/modules/simulation/engine/grid.js';
import type {
  EngineRobot,
  RobotCondition,
  Traveller,
} from '../src/modules/simulation/engine/robot-state.js';
import {
  runTick,
  type RobotOutcome,
} from '../src/modules/simulation/engine/simulation-engine.js';

export interface RobotOptions {
  condition?: RobotCondition;
  phase?: EngineRobot['phase'];
  target?: Cell | null;
  nextStep?: Cell | null;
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
  phase: 'IDLE',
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

  constructor(
    private readonly grid: Grid,
    robots: readonly EngineRobot[],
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
    this.robots.set(id, { ...robot, target, nextStep: null });
  }

  setCondition(id: string, condition: RobotCondition): void {
    const robot = this.get(id);
    this.robots.set(id, { ...robot, ...condition });
  }

  advance(): RobotOutcome[] {
    this.tick += 1;
    const outcomes = runTick({
      tick: this.tick,
      grid: this.grid,
      robots: this.state,
    });

    for (const outcome of outcomes) {
      this.apply(outcome);
    }

    return outcomes;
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
    this.paths.set(robot.id, remaining);
    this.robots.set(robot.id, {
      ...robot,
      ...getCondition(outcome),
      position,
      nextStep: remaining[0] ?? null,
    });
  }
}
