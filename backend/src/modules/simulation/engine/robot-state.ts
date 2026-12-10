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

export type EngineRobot = RobotCondition & {
  id: string;
  name: string;
  position: Cell;
  target: Cell | null;
  nextStep: Cell | null;
  phase: RobotPhase;
};

export type Traveller = EngineRobot & { target: Cell };

export type RobotEvent =
  { type: 'STEP_APPLIED' } | { type: 'STEP_DENIED'; reason: RobotWaitReason };

const MOVING_PHASES: ReadonlySet<RobotPhase> = new Set([
  'TO_PICKUP',
  'TO_DROPOFF',
]);

export const canMove = ({ mode, phase }: EngineRobot): boolean =>
  mode !== 'FAULTY' && MOVING_PHASES.has(phase);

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
