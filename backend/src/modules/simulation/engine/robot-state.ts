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
  pickupPlatformId?: string | null;
  dropoffPlatformId?: string | null;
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
  updatedTick: number;
};

export type Traveller = EngineRobot & { target: Cell };

export type RobotEvent =
  { type: 'STEP_APPLIED' } | { type: 'STEP_DENIED'; reason: RobotWaitReason };

const MOVING_PHASES: ReadonlySet<RobotPhase> = new Set([
  'TO_PICKUP',
  'TO_DROPOFF',
  'RETURNING_TO_CHARGER',
]);

export const isResting = ({ phase }: Pick<EngineRobot, 'phase'>): boolean =>
  phase === 'IDLE' || phase === 'PARKED';

export const isReturning = ({ phase }: Pick<EngineRobot, 'phase'>): boolean =>
  phase === 'RETURNING_TO_CHARGER';

export const isAvailable = (robot: Pick<EngineRobot, 'phase'>): boolean =>
  isResting(robot) || isReturning(robot);

export function getStatus(robot: Pick<EngineRobot, 'mode' | 'phase'>) {
  if (robot.mode !== 'ACTIVE') {
    return robot.mode;
  }

  return isAvailable(robot) ? 'FREE' : 'BUSY';
}

export const canMove = (robot: EngineRobot): boolean =>
  robot.mode !== 'FAULTY' &&
  (MOVING_PHASES.has(robot.phase) ||
    (isResting(robot) && robot.refuge !== null));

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
  { mode, phase, target, position: oldPosition }: EngineRobot,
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
    case 'RETURNING_TO_CHARGER':
      return hasArrived ? 'PARKED' : phase;
    case 'PARKED':
      return isSameCell(position, oldPosition) ? phase : 'IDLE';
  }
}
