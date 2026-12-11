import type { TickResult } from './engine/deliveries.js';
import { isSameCell, type Cell } from './engine/grid.js';
import {
  compareIds,
  getStatus,
  isAvailable,
  type EngineRobot,
} from './engine/robot-state.js';
import type { RobotStateResponse } from './simulation-robots.schemas.js';

type RobotView = Pick<
  RobotStateResponse,
  | 'phase'
  | 'mode'
  | 'status'
  | 'target'
  | 'currentTaskId'
  | 'carriedTaskId'
  | 'hasCargo'
>;

type RobotState = Pick<EngineRobot, 'phase' | 'mode' | 'target' | 'task'>;

type StateChangedEvent = RobotView & {
  event: 'robot.state_changed';
  runId: string;
  robotId: string;
  tick: number;
};

interface CargoEvent {
  runId: string;
  robotId: string;
  taskId: string;
  tick: number;
  position: Cell;
  carriedTaskId: string | null;
  hasCargo: boolean;
}

export type StreamEvent =
  | {
      event: 'robot.moved';
      runId: string;
      robotId: string;
      tick: number;
      from: Cell;
      to: Cell;
    }
  | (CargoEvent & { event: 'robot.loaded'; pickupPlatformId?: string })
  | (CargoEvent & { event: 'robot.unloaded'; dropoffPlatformId?: string })
  | StateChangedEvent;

export interface SnapshotMessage {
  event: 'simulation.snapshot';
  runId: string;
  tick: number;
  tickDurationMs: number;
  robots: (RobotView & { robotId: string; position: Cell })[];
}

export const toRobotView = ({
  phase,
  mode,
  status,
  target,
  currentTaskId,
  carriedTaskId,
  hasCargo,
}: RobotView): RobotView => ({
  phase,
  mode,
  status,
  target,
  currentTaskId,
  carriedTaskId,
  hasCargo,
});

function describeState({ phase, mode, target, task }: RobotState): RobotView {
  const currentTaskId = task?.id ?? null;
  const isCarrying = phase === 'TO_DROPOFF' || phase === 'UNLOADING';
  const carriedTaskId = isCarrying ? currentTaskId : null;

  return {
    phase,
    mode,
    status: getStatus({ mode, phase }),
    target,
    currentTaskId,
    carriedTaskId,
    hasCargo: carriedTaskId !== null,
  };
}

const isSameState = (a: RobotState, b: RobotState): boolean =>
  a.phase === b.phase &&
  a.mode === b.mode &&
  a.target?.x === b.target?.x &&
  a.target?.y === b.target?.y;

function findStateChanges(
  runId: string,
  tick: number,
  robots: readonly EngineRobot[],
  { plannedRobots, outcomes, phaseChanges }: TickResult,
): StateChangedEvent[] {
  const oldStates = new Map(robots.map((robot) => [robot.id, robot]));
  const modes = new Map(outcomes.map(({ robot, mode }) => [robot.id, mode]));
  const changes = new Map(
    phaseChanges.map((change) => [change.robot.id, change]),
  );

  return plannedRobots.toSorted(compareIds).flatMap((robot) => {
    const { phase, target } = changes.get(robot.id) ?? robot;
    const state = {
      phase,
      target,
      mode: modes.get(robot.id) ?? robot.mode,
      task: isAvailable({ phase }) ? null : robot.task,
    };
    const oldState = oldStates.get(robot.id);

    return oldState && isSameState(oldState, state)
      ? []
      : [
          {
            event: 'robot.state_changed',
            runId,
            robotId: robot.id,
            tick,
            ...describeState(state),
          },
        ];
  });
}

export function toStreamEvents(
  runId: string,
  tick: number,
  robots: readonly EngineRobot[],
  result: TickResult,
): StreamEvent[] {
  const { outcomes, phaseChanges } = result;
  const moves = outcomes
    .filter(({ robot, position }) => !isSameCell(robot.position, position))
    .map(({ robot, position }) => ({
      event: 'robot.moved' as const,
      runId,
      robotId: robot.id,
      tick,
      from: robot.position,
      to: position,
    }));
  const cargo = phaseChanges.flatMap(
    ({ robot, task, position }): StreamEvent[] => {
      if (!task) {
        return [];
      }
      const subject = {
        runId,
        robotId: robot.id,
        taskId: task.id,
        tick,
        position,
      };
      const { pickupPlatformId, dropoffPlatformId } = task;

      if (robot.phase === 'LOADING') {
        return [
          {
            event: 'robot.loaded',
            ...subject,
            carriedTaskId: task.id,
            hasCargo: true,
            ...(pickupPlatformId && { pickupPlatformId }),
          },
        ];
      }

      return robot.phase === 'UNLOADING'
        ? [
            {
              event: 'robot.unloaded',
              ...subject,
              carriedTaskId: null,
              hasCargo: false,
              ...(dropoffPlatformId && { dropoffPlatformId }),
            },
          ]
        : [];
    },
  );

  const states = findStateChanges(runId, tick, robots, result);

  return [...moves, ...cargo, ...states];
}
