import type {
  AlertCategory,
  RobotWaitReason,
} from '../../../generated/prisma/enums.js';
import { resolveCollisions } from './collision-resolver.js';
import type { Cell } from './grid.js';
import {
  compareIds,
  transition,
  type EngineRobot,
  type RobotCondition,
  type RobotEvent,
} from './robot-state.js';
import { planTraffic, type World } from './traffic-manager.js';

export const STALLED_AFTER_TICKS = 20;

export type TrafficAlert = Extract<
  AlertCategory,
  'UNREACHABLE_TARGET' | 'DEADLOCK' | 'BLOCKED_BY_FAULTY_ROBOT' | 'STARVATION'
>;

export type RobotOutcome = RobotCondition & {
  robot: EngineRobot;
  position: Cell;
  newPath: readonly Cell[] | null;
  alert: TrafficAlert | null;
};

const ALERT_CATEGORIES: Readonly<Record<RobotWaitReason, TrafficAlert>> = {
  NO_PATH: 'UNREACHABLE_TARGET',
  SWAP_CONFLICT: 'DEADLOCK',
  CYCLE_REJECTED: 'DEADLOCK',
  FAULTY_ROBOT_BLOCKING: 'BLOCKED_BY_FAULTY_ROBOT',
  CELL_OCCUPIED: 'STARVATION',
  LOWER_PRIORITY: 'STARVATION',
};

function findAlert(
  condition: RobotCondition,
  tick: number,
): TrafficAlert | null {
  if (condition.mode !== 'WAITING') {
    return null;
  }
  const { waitReason, waitingSinceTick } = condition;
  const alertAfterTicks = waitReason === 'NO_PATH' ? 0 : STALLED_AFTER_TICKS;

  return tick - waitingSinceTick === alertAfterTicks
    ? ALERT_CATEGORIES[waitReason]
    : null;
}

export function runTick(world: World): RobotOutcome[] {
  const { tick, grid, robots } = world;
  const plan = planTraffic(world);
  const { granted, refused } = resolveCollisions(grid, robots, plan.steps);

  const settle = (
    robot: EngineRobot,
    position: Cell,
    event: RobotEvent,
  ): RobotOutcome => {
    const condition = transition(robot, event, tick);

    return {
      ...condition,
      robot,
      position,
      newPath: plan.newPaths.get(robot.id) ?? null,
      alert: findAlert(condition, tick),
    };
  };
  const moved = granted.map(({ robot, to }) =>
    settle(robot, to, { type: 'STEP_APPLIED' }),
  );
  const held = [...plan.refused, ...refused].map(({ robot, reason }) =>
    settle(robot, robot.position, { type: 'STEP_DENIED', reason }),
  );

  return [...moved, ...held].sort((a, b) => compareIds(a.robot, b.robot));
}
