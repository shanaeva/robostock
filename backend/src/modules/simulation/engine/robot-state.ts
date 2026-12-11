import type {
  RobotMode,
  RobotPhase,
  RobotWaitReason,
} from '../../../generated/prisma/enums.js';
import { isSameCell, type Cell } from './grid.js';

export type RobotCondition =
  | {
      mode: Exclude<RobotMode, 'WAITING'>;
      waitReason: null;
      waitingSinceTick: null;
    }
  | {
      mode: 'WAITING';
      waitReason: RobotWaitReason;
      waitingSinceTick: number;
    };

export interface DeliveryTask {
  id: string;
  pickup: Cell;
  dropoff: Cell;
}

export type EngineRobot = RobotCondition & {
  id: string;
  name: string;
  position: Cell;
  target: Cell | null;
  nextStep: Cell | null;
  refuge: Cell | null;
  phase: RobotPhase;
  task: DeliveryTask | null;
  assignedTick: number | null;
};

export type Traveller = EngineRobot & { target: Cell };

export type RobotEvent =
  { type: 'STEP_APPLIED' } | { type: 'STEP_DENIED'; reason: RobotWaitReason };

const MOVING_PHASES: ReadonlySet<RobotPhase> = new Set([
  'TO_PICKUP',
  'TO_DROPOFF',
]);

export const canMove = ({ mode, phase, refuge }: EngineRobot): boolean =>
  mode !== 'FAULTY' &&
  (MOVING_PHASES.has(phase) || (phase === 'IDLE' && refuge !== null));

export const isHolding = ({ position, refuge }: EngineRobot): boolean =>
  refuge !== null && isSameCell(position, refuge);

export const isSteppingAside = (robot: EngineRobot): boolean =>
  canMove(robot) && robot.refuge !== null && !isHolding(robot);

export const isTravelling = (robot: EngineRobot): robot is Traveller =>
  canMove(robot) &&
  robot.target !== null &&
  !isSameCell(robot.position, robot.target);

export const compareIds = (
  a: Pick<EngineRobot, 'id'>,
  b: Pick<EngineRobot, 'id'>,
): number => (a.id < b.id ? -1 : 1);

export function transition(
  { mode, waitingSinceTick }: RobotCondition,
  event: RobotEvent,
  tick: number,
): RobotCondition {
  if (mode === 'FAULTY') {
    return { mode, waitReason: null, waitingSinceTick: null };
  }

  if (event.type === 'STEP_APPLIED') {
    return { mode: 'ACTIVE', waitReason: null, waitingSinceTick: null };
  }

  return {
    mode: 'WAITING',
    waitReason: event.reason,
    waitingSinceTick: waitingSinceTick ?? tick,
  };
}

export function getNextPhase(
  { mode, phase, target }: EngineRobot,
  position: Cell,
): RobotPhase {
  const hasArrived = target !== null && isSameCell(position, target);

  if (mode === 'FAULTY') {
    return phase;
  }

  switch (phase) {
    case 'TO_PICKUP':
      return hasArrived ? 'LOADING' : phase;
    case 'LOADING':
      return 'TO_DROPOFF';
    case 'TO_DROPOFF':
      return hasArrived ? 'UNLOADING' : phase;
    case 'UNLOADING':
    case 'IDLE':
      return 'IDLE';
  }
}
